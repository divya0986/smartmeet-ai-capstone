from fastapi import FastAPI, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Dict, Optional
from collections import Counter
from faster_whisper import WhisperModel
from google import genai
from google.genai import types
import sqlite3
import tempfile
import json
import os
import re
from datetime import datetime

app = FastAPI(title="SmartMeet AI Engine v7.2 (Presentation Ready)")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize Multilingual Whisper & Gemini Client
whisper_model = WhisperModel("tiny", device="cpu", compute_type="int8")
gemini_api_key = os.environ.get("GEMINI_API_KEY")
ai_client = genai.Client(api_key=gemini_api_key) if gemini_api_key else None

# Initialize SQLite Database
DB_PATH = "smartmeet.db"

def init_db():
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS meetings (
            id TEXT PRIMARY KEY,
            room_name TEXT,
            created_at TEXT,
            analysis_json TEXT,
            transcripts_json TEXT
        )
    """)
    conn.commit()
    conn.close()

init_db()

class TranscriptEntry(BaseModel):
    speaker: str
    text: str
    timestamp: str
    lang: Optional[str] = "en-US"

class MeetingAnalysisRequest(BaseModel):
    room_name: str
    transcripts: List[TranscriptEntry]

class MeetingQuestionRequest(BaseModel):
    question: str
    transcripts: List[TranscriptEntry]

class AIAnalysisResponse(BaseModel):
    summary: str
    action_items: List[str]
    decisions: List[str]
    deadlines: List[str]
    blockers: List[str]
    sentiment: str

@app.get("/")
def health_check():
    return {
        "status": "SmartMeet AI Engine v7.2 Running",
        "llm_enabled": ai_client is not None,
        "whisper_model": "tiny (multilingual)",
        "multilingual_support": ["en-US", "hi-IN", "mr-IN"],
        "database": "SQLite Connected"
    }

@app.post("/transcribe")
async def transcribe_audio(
    file: UploadFile = File(...),
    speaker: str = Form("Speaker"),
    lang: str = Form("en-US")
):
    tmp_path = None
    try:
        audio_bytes = await file.read()
        if len(audio_bytes) < 1000:
            return {"text": "", "speaker": speaker}
        suffix = ".wav" if (file.filename and file.filename.endswith(".wav")) else ".webm"
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
            tmp.write(audio_bytes)
            tmp_path = tmp.name

        whisper_lang = lang.split("-")[0] if lang else "en"
        segments, _ = whisper_model.transcribe(
            tmp_path,
            language=whisper_lang,
            beam_size=1,
            vad_filter=False,
            condition_on_previous_text=False
        )
        text = " ".join([seg.text.strip() for seg in segments]).strip()
        if text.lower() in {"you", "you.", "thank you.", "thanks.", "bye.", ".", "subtitle by", "mbc"}:
            text = ""
        return {"text": text, "speaker": speaker}
    except Exception as e:
        print("Transcribe error:", e)
        return {"text": "", "speaker": speaker, "error": str(e)}
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)

@app.post("/analyze")
def analyze_meeting(data: MeetingAnalysisRequest):
    if not data.transcripts:
        return {
            "summary": "No speech or transcript was recorded during this session.",
            "action_items": [],
            "decisions": [],
            "deadlines": [],
            "blockers": [],
            "participants": [],
            "speaker_stats": {},
            "keywords": [],
            "sentiment": "Neutral",
            "word_count": 0
        }

    participants = list({t.speaker for t in data.transcripts})
    all_text = " ".join([t.text for t in data.transcripts])
    word_count = len(all_text.split())

    speaker_words = Counter()
    for t in data.transcripts:
        speaker_words[t.speaker] += len(t.text.split())
    total_w = sum(speaker_words.values()) or 1
    speaker_stats = {
        spk: round((cnt / total_w) * 100) for spk, cnt in speaker_words.items()
    }

    formatted_transcript = "\n".join(
        [f"[{t.timestamp}] [{t.lang or 'en-US'}] {t.speaker}: {t.text}" for t in data.transcripts]
    )

    result_payload = None

    if ai_client:
        try:
            prompt = f"""
            Analyze the following multi-language meeting transcript (which may contain English, Hindi, or Marathi) from room '{data.room_name}'.
            Translate and synthesize all points into clear, professional English.
            Extract a concise executive summary, concrete action items (with speaker names if mentioned),
            key decisions made, deadlines mentioned, and any blockers or risks.
            Also classify the overall sentiment (e.g., 'Productive & Positive', 'Needs Attention', 'Focused & Neutral').
            If a category has nothing mentioned, return a single item list like ["None recorded."].

            Transcript:
            {formatted_transcript}
            """
            response = ai_client.models.generate_content(
                model="gemini-2.5-flash",
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=AIAnalysisResponse,
                    temperature=0.2,
                ),
            )
            llm_data = json.loads(response.text)
            result_payload = {
                **llm_data,
                "participants": participants,
                "speaker_stats": speaker_stats,
                "keywords": [],
                "word_count": word_count,
            }
        except Exception as e:
            print("LLM Fallback triggered:", e)

    if not result_payload:
        key_points = [t.text for t in data.transcripts if len(t.text.split()) >= 3][:4]
        action_kw = ["will", "need to", "should", "must", "prepare", "करना", "करेंगे", "बनाना", "करायचे", "करावे"]
        decision_kw = ["decided", "agreed", "finalized", "approved", "तय", "निर्णय", "ठरले", "मंजूर"]
        deadline_kw = ["friday", "tomorrow", "today", "deadline", "next week", "कल", "आज", "शुक्रवार", "उद्या", "आजच"]
        blocker_kw = ["issue", "error", "problem", "delay", "bug", "समस्या", "दिक्कत", "अडचण", "त्रुटी"]

        result_payload = {
            "summary": f"Meeting '{data.room_name}' involved {', '.join(participants)} ({word_count} words). "
                       + ("Highlights: " + " | ".join(key_points) if key_points else ""),
            "action_items": [f"[{t.speaker}] {t.text}" for t in data.transcripts if any(k in t.text.lower() for k in action_kw)] or ["No explicit action items detected."],
            "decisions": [f"[{t.speaker}] {t.text}" for t in data.transcripts if any(k in t.text.lower() for k in decision_kw)] or ["No explicit decisions recorded."],
            "deadlines": [f"[{t.speaker}] {t.text}" for t in data.transcripts if any(k in t.text.lower() for k in deadline_kw)] or ["No specific deadlines mentioned."],
            "blockers": [f"[{t.speaker}] {t.text}" for t in data.transcripts if any(k in t.text.lower() for k in blocker_kw)] or ["No blockers reported."],
            "participants": participants,
            "speaker_stats": speaker_stats,
            "keywords": [],
            "sentiment": "Focused & Neutral",
            "word_count": word_count
        }

    try:
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        meeting_id = str(int(datetime.now().timestamp() * 1000))
        created_at = datetime.now().strftime("%Y-%m-%d %I:%M %p")
        cursor.execute(
            "INSERT INTO meetings (id, room_name, created_at, analysis_json, transcripts_json) VALUES (?, ?, ?, ?, ?)",
            (meeting_id, data.room_name, created_at, json.dumps(result_payload), json.dumps([t.model_dump() for t in data.transcripts]))
        )
        conn.commit()
        conn.close()
    except Exception as e:
        print("DB Save Error:", e)

    return result_payload

@app.post("/ask")
def ask_meeting(data: MeetingQuestionRequest):
    if not data.transcripts:
        return {"answer": "No transcript available yet to answer questions."}

    formatted_transcript = "\n".join(
        [f"[{t.timestamp}] [{t.lang or 'en-US'}] {t.speaker}: {t.text}" for t in data.transcripts]
    )

    if ai_client:
        try:
            prompt = f"""
            You are a multilingual AI meeting assistant. The transcript below may contain English, Hindi, or Marathi.
            Answer the user's question in clear English based ONLY on the meeting transcript below.
            Keep the answer concise, direct, and cite who said it if relevant.

            Transcript:
            {formatted_transcript}

            Question: {data.question}
            """
            response = ai_client.models.generate_content(
                model="gemini-2.5-flash",
                contents=prompt,
            )
            return {"answer": response.text.strip()}
        except Exception as e:
            print("Ask LLM Fallback:", e)

    q_words = {w for w in re.findall(r"\w+", data.question.lower()) if len(w) >= 2}
    best_matches = []
    for entry in data.transcripts:
        e_words = {w for w in re.findall(r"\w+", entry.text.lower()) if len(w) >= 2}
        overlap = len(q_words & e_words)
        if overlap > 0:
            best_matches.append((overlap, f"[{entry.timestamp}] {entry.speaker}: \"{entry.text}\""))

    best_matches.sort(reverse=True, key=lambda x: x[0])
    if best_matches:
        return {"answer": f"Based on the discussion: {' | '.join([m[1] for m in best_matches[:2]])}"}
    return {"answer": "No exact match found in the transcript for that question."}

@app.get("/meetings")
def get_saved_meetings():
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("SELECT id, room_name, created_at, analysis_json, transcripts_json FROM meetings ORDER BY id DESC")
    rows = cursor.fetchall()
    conn.close()

    meetings = []
    for row in rows:
        meetings.append({
            "id": row[0],
            "roomName": row[1],
            "date": row[2],
            "analysis": json.loads(row[3]),
            "transcripts": json.loads(row[4])
        })
    return meetings

@app.delete("/meetings/{meeting_id}")
def delete_meeting(meeting_id: str):
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("DELETE FROM meetings WHERE id = ?", (meeting_id,))
    conn.commit()
    conn.close()
    return {"deleted": True}