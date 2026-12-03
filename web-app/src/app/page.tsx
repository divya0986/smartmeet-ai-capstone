"use client";

import { useState, useEffect, useRef } from "react";
import {
  Video,
  VideoOff,
  Users,
  Sparkles,
  ArrowRight,
  PlusCircle,
  Mic,
  MicOff,
  MonitorUp,
  MessageSquare,
  PhoneOff,
  FileText,
  CheckCircle2,
  ListTodo,
  Bot,
  Send,
  Download,
  History,
  Trash2,
  BarChart3,
  Subtitles,
  Copy,
  Check,
  Clock,
  AlertTriangle,
  CalendarClock,
  HelpCircle,
  Languages,
  QrCode,
  Share2,
  X,
} from "lucide-react";

interface TranscriptEntry {
  speaker: string;
  text: string;
  timestamp: string;
  lang?: string;
}

interface ChatMessage {
  sender: string;
  text: string;
  time: string;
}

interface RemotePeer {
  id: string;
  username: string;
  stream: MediaStream | null;
}

interface AIAnalysis {
  summary: string;
  action_items: string[];
  decisions: string[];
  deadlines: string[];
  blockers: string[];
  participants: string[];
  speaker_stats: Record<string, number>;
  keywords: string[];
  sentiment: string;
  word_count: number;
}

interface SavedMeeting {
  id: string;
  roomName: string;
  date: string;
  analysis: AIAnalysis;
  transcripts: TranscriptEntry[];
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

type PeerConnectionDictionary = Record<string, RTCPeerConnection>;

const CAPTION_LANGUAGES = [
  { code: "en-US", label: "English", badge: "EN" },
  { code: "hi-IN", label: "हिन्दी (Hindi)", badge: "HI" },
  { code: "mr-IN", label: "मराठी (Marathi)", badge: "MR" },
];

// Helper: Encode raw Float32 PCM samples into a standard 16kHz Mono WAV Blob
function encodeWavBlob(samples: Float32Array, inputSampleRate: number): Blob {
  const targetRate = 16000;
  const ratio = inputSampleRate / targetRate;
  const newLength = Math.round(samples.length / ratio);
  const downsampled = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    downsampled[i] = samples[Math.min(samples.length - 1, Math.round(i * ratio))];
  }

  const buffer = new ArrayBuffer(44 + downsampled.length * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + downsampled.length * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, downsampled.length * 2, true);

  let offset = 44;
  for (let i = 0; i < downsampled.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, downsampled[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  return new Blob([buffer], { type: "audio/wav" });
}

function extractCleanRoomCode(input: string): string {
  let clean = input.trim();
  while (clean.includes("room=")) {
    try {
      const urlObj = new URL(
        clean.startsWith("http") ? clean : `http://x/?${clean}`
      );
      const r = urlObj.searchParams.get("room");
      if (!r || r === clean) break;
      clean = decodeURIComponent(r);
    } catch {
      clean = clean.split("room=").pop() || clean;
      break;
    }
  }
  return clean.trim();
}

function RemoteVideoTile({ peer }: { peer: RemotePeer }) {
  const videoEl = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoEl.current;
    if (el && peer.stream) {
      el.srcObject = peer.stream;
    }
  }, [peer.stream]);

  return (
    <div className="relative bg-zinc-900 border border-emerald-500/40 rounded-2xl overflow-hidden flex items-center justify-center min-h-[200px]">
      {peer.stream ? (
        <video
          ref={videoEl}
          autoPlay
          playsInline
          className="w-full h-full object-cover scale-x-[-1]"
        />
      ) : (
        <div className="flex flex-col items-center gap-3">
          <div className="w-20 h-20 rounded-full bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center text-2xl font-bold text-emerald-300">
            {peer.username.charAt(0).toUpperCase()}
          </div>
          <span className="text-xs text-zinc-300">
            {peer.username} joined the room
          </span>
        </div>
      )}
      <div className="absolute bottom-3 left-3 bg-black/75 backdrop-blur-md border border-zinc-700 text-white text-xs px-3 py-1.5 rounded-lg flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
        <span>{peer.username}</span>
      </div>
    </div>
  );
}

export default function Home() {
  const [roomName, setRoomName] = useState("");
  const [username, setUsername] = useState("");
  const [inMeeting, setInMeeting] = useState(false);
  const [secondsElapsed, setSecondsElapsed] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [shareFeedback, setShareFeedback] = useState("");

  const [camOn, setCamOn] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [audioLevel, setAudioLevel] = useState(0);
  const [screenSharing, setScreenSharing] = useState(false);
  const [mediaNotice, setMediaNotice] = useState("");

  const [remotePeers, setRemotePeers] = useState<RemotePeer[]>([]);

  const [sideTab, setSideTab] = useState<"ai" | "chat">("ai");
  const [showSidebar, setShowSidebar] = useState(true);
  const [captionLang, setCaptionLang] = useState("en-US");
  const [isListening, setIsListening] = useState(false);
  const [captionStatus, setCaptionStatus] = useState("");
  const [liveCaption, setLiveCaption] = useState("");
  const [speechError, setSpeechError] = useState("");
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
  const [manualNote, setManualNote] = useState("");
  const [aiResult, setAiResult] = useState<AIAnalysis | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const [aiQuestion, setAiQuestion] = useState("");
  const [aiAnswer, setAiAnswer] = useState("");
  const [isAsking, setIsAsking] = useState(false);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");

  const [savedMeetings, setSavedMeetings] = useState<SavedMeeting[]>([]);
  const [selectedHistory, setSelectedHistory] = useState<SavedMeeting | null>(null);

  const [peerId] = useState<string>(() =>
    Math.random().toString(36).substring(2, 9)
  );
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const peersMapRef = useRef<PeerConnectionDictionary>({});
  const channelRef = useRef<BroadcastChannel | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const transcriptsRef = useRef<TranscriptEntry[]>([]);
  const chatMessagesRef = useRef<ChatMessage[]>([]);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const wavCtxRef = useRef<AudioContext | null>(null);
  const wavIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pcmBufferRef = useRef<Float32Array[]>([]);
  const shouldListenRef = useRef<boolean>(false);
  const captionLangRef = useRef<string>("en-US");
  const lastFinalTextRef = useRef<{ text: string; time: number }>({
    text: "",
    time: 0,
  });

  useEffect(() => {
    transcriptsRef.current = transcripts;
  }, [transcripts]);

  useEffect(() => {
    chatMessagesRef.current = chatMessages;
  }, [chatMessages]);

  useEffect(() => {
    captionLangRef.current = captionLang;
  }, [captionLang]);

  const fetchSavedMeetings = async () => {
    try {
      const res = await fetch("http://127.0.0.1:8000/meetings");
      if (res.ok) {
        const data = await res.json();
        setSavedMeetings(data);
        return;
      }
    } catch {}
    const stored = localStorage.getItem("smartmeet_history");
    if (stored) {
      try {
        setSavedMeetings(JSON.parse(stored));
      } catch {}
    }
  };

  useEffect(() => {
    fetchSavedMeetings();
    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get("room");
    if (urlRoom) setRoomName(extractCleanRoomCode(urlRoom));
  }, []);

  useEffect(() => {
    if (!inMeeting) {
      setSecondsElapsed(0);
      setShowQrModal(false);
      setShareFeedback("");
      return;
    }
    const interval = setInterval(() => setSecondsElapsed((s) => s + 1), 1000);
    return () => clearInterval(interval);
  }, [inMeeting]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60)
      .toString()
      .padStart(2, "0");
    const s = (sec % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  };

  const getLangBadge = (code?: string) => {
    return (
      CAPTION_LANGUAGES.find((l) => l.code === code)?.badge ||
      CAPTION_LANGUAGES.find((l) => l.code === captionLangRef.current)?.badge ||
      "EN"
    );
  };

  const getInviteUrl = () => {
    const cleanRoom = extractCleanRoomCode(roomName);
    if (typeof window === "undefined") return "";
    return `${window.location.origin}/?room=${encodeURIComponent(cleanRoom)}`;
  };

  const buildQrCardBlob = async (): Promise<Blob | null> => {
    try {
      const inviteUrl = getInviteUrl();
      const qrApiUrl = `https://api.qrserver.com/v1/create-qr-code/?size=280x280&margin=12&data=${encodeURIComponent(
        inviteUrl
      )}`;
      const response = await fetch(qrApiUrl);
      const rawBlob = await response.blob();
      const imgBitmap = await createImageBitmap(rawBlob);

      const canvas = document.createElement("canvas");
      canvas.width = 420;
      canvas.height = 510;
      const ctx = canvas.getContext("2d");
      if (!ctx) return rawBlob;

      ctx.fillStyle = "#18181b";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.strokeStyle = "#6366f1";
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 24px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("SmartMeet AI Invite", canvas.width / 2, 54);

      ctx.fillStyle = "#a1a1aa";
      ctx.font = "15px sans-serif";
      ctx.fillText(`Host: ${username}`, canvas.width / 2, 82);

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(60, 102, 300, 300);
      ctx.drawImage(imgBitmap, 70, 112, 280, 280);

      ctx.fillStyle = "#a5b4fc";
      ctx.font = "bold 18px monospace";
      ctx.fillText(`Room: ${extractCleanRoomCode(roomName)}`, canvas.width / 2, 438);

      ctx.fillStyle = "#d4d4d8";
      ctx.font = "12px sans-serif";
      ctx.fillText("Scan QR or open link to join", canvas.width / 2, 468);

      return await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((blob) => resolve(blob), "image/png")
      );
    } catch {
      return null;
    }
  };

  const stopSpeechEngine = () => {
    shouldListenRef.current = false;
    setIsListening(false);
    setLiveCaption("");
    setCaptionStatus("");
    if (wavIntervalRef.current) {
      clearInterval(wavIntervalRef.current);
      wavIntervalRef.current = null;
    }
    if (wavCtxRef.current) {
      wavCtxRef.current.close().catch(() => {});
      wavCtxRef.current = null;
    }
    pcmBufferRef.current = [];
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
  };

  const stopAllMedia = () => {
    stopSpeechEngine();
    Object.values(peersMapRef.current).forEach((pc) => pc.close());
    peersMapRef.current = {};
    setRemotePeers([]);

    if (channelRef.current) {
      channelRef.current.postMessage({
        type: "leave",
        senderId: peerId,
      });
      channelRef.current.close();
      channelRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setScreenSharing(false);
    setAudioLevel(0);
  };

  const setupAudioVisualizer = (stream: MediaStream) => {
    try {
      const audioTrack = stream.getAudioTracks()[0];
      if (!audioTrack) return;
      const ctx = new AudioContext();
      if (ctx.state === "suspended") ctx.resume();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(new MediaStream([audioTrack]));
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);

      const dataArr = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!audioCtxRef.current) return;
        analyser.getByteFrequencyData(dataArr);
        const avg = dataArr.reduce((a, b) => a + b, 0) / dataArr.length;
        setAudioLevel(Math.min(100, Math.round(avg * 2.2)));
        requestAnimationFrame(tick);
      };
      tick();
    } catch {}
  };

  const pushTranscript = (entry: TranscriptEntry) => {
    const normalized = entry.text.trim().toLowerCase();
    const now = Date.now();
    // Prevent duplicate entries if both Web Speech & Whisper capture the same phrase
    if (
      normalized === lastFinalTextRef.current.text &&
      now - lastFinalTextRef.current.time < 5000
    ) {
      return;
    }
    lastFinalTextRef.current = { text: normalized, time: now };

    setTranscripts((prev) => [...prev, entry]);
    const badge = getLangBadge(entry.lang);
    const subtitleLine = `[${badge}] ${entry.speaker}: ${entry.text}`;
    setLiveCaption(subtitleLine);
    channelRef.current?.postMessage({
      type: "transcript",
      senderId: peerId,
      payload: entry,
    });
    channelRef.current?.postMessage({
      type: "live_caption",
      senderId: peerId,
      text: subtitleLine,
    });
  };

  const startSpeechEngine = async (overrideLang?: string) => {
    stopSpeechEngine();
    setSpeechError("");
    shouldListenRef.current = true;
    setIsListening(true);

    const activeLang = overrideLang || captionLangRef.current;
    setCaptionStatus("Connecting mic...");

    let audioSourceStream = localStreamRef.current;
    if (!audioSourceStream || audioSourceStream.getAudioTracks().length === 0) {
      try {
        audioSourceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        localStreamRef.current = audioSourceStream;
        setMicOn(true);
        setupAudioVisualizer(audioSourceStream);
      } catch {
        setSpeechError(
          "Mic blocked! Click the lock icon next to localhost:3000 and set Microphone to Allow."
        );
        shouldListenRef.current = false;
        setIsListening(false);
        setCaptionStatus("");
        return;
      }
    }

    // Engine 1: Instant Browser Web Speech API (word-by-word real-time display)
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const SpeechRecognition =
      win.SpeechRecognition || win.webkitSpeechRecognition;

    if (SpeechRecognition) {
      const launchBrowserRec = () => {
        if (!shouldListenRef.current) return;
        const rec = new SpeechRecognition();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = activeLang;

        rec.onresult = (event: SpeechRecognitionEventLike) => {
          let interimText = "";
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const piece = event.results[i][0].transcript;
            if (event.results[i].isFinal) {
              const cleanText = piece.trim();
              if (cleanText) {
                const time = new Date().toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                });
                pushTranscript({
                  speaker: username,
                  text: cleanText,
                  timestamp: time,
                  lang: activeLang,
                });
              }
            } else {
              interimText += piece;
            }
          }
          if (interimText.trim()) {
            const badge = getLangBadge(activeLang);
            const liveLine = `[${badge}] ${username}: ${interimText.trim()}`;
            setLiveCaption(liveLine);
            channelRef.current?.postMessage({
              type: "live_caption",
              senderId: peerId,
              text: liveLine,
            });
          }
        };

        rec.onend = () => {
          if (shouldListenRef.current) {
            setTimeout(launchBrowserRec, 250);
          }
        };

        recognitionRef.current = rec;
        try {
          rec.start();
        } catch {}
      };
      launchBrowserRec();
    }

    // Engine 2: Pure PCM WAV Capture -> Python Whisper /transcribe (reliable backup)
    try {
      const audioTrack = audioSourceStream.getAudioTracks()[0];
      const wavCtx = new AudioContext();
      if (wavCtx.state === "suspended") await wavCtx.resume();
      wavCtxRef.current = wavCtx;

      const source = wavCtx.createMediaStreamSource(new MediaStream([audioTrack]));
      const processor = wavCtx.createScriptProcessor(4096, 1, 1);
      pcmBufferRef.current = [];

      processor.onaudioprocess = (e) => {
        if (!shouldListenRef.current) return;
        const channelData = e.inputBuffer.getChannelData(0);
        pcmBufferRef.current.push(new Float32Array(channelData));
      };

      source.connect(processor);
      processor.connect(wavCtx.destination);
      setCaptionStatus("Mic Active — Listening...");

      wavIntervalRef.current = setInterval(async () => {
        if (!shouldListenRef.current || pcmBufferRef.current.length === 0) return;
        const chunks = pcmBufferRef.current;
        pcmBufferRef.current = [];

        const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
        const merged = new Float32Array(totalLen);
        let offset = 0;
        let maxAmp = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          for (let j = 0; j < c.length; j += 16) {
            const abs = Math.abs(c[j]);
            if (abs > maxAmp) maxAmp = abs;
          }
          offset += c.length;
        }

        // Skip sending pure silence
        if (maxAmp < 0.01) {
          setCaptionStatus("Mic Active — Speak now...");
          return;
        }

        setCaptionStatus("Transcribing speech...");
        const wavBlob = encodeWavBlob(merged, wavCtx.sampleRate);
        const formData = new FormData();
        formData.append("file", wavBlob, "speech.wav");
        formData.append("speaker", username);
        formData.append("lang", captionLangRef.current);

        try {
          const res = await fetch("http://127.0.0.1:8000/transcribe", {
            method: "POST",
            body: formData,
          });
          if (res.ok) {
            const data = await res.json();
            if (data.text && data.text.trim()) {
              const time = new Date().toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              });
              pushTranscript({
                speaker: username,
                text: data.text.trim(),
                timestamp: time,
                lang: captionLangRef.current,
              });
            }
          }
        } catch {}
        if (shouldListenRef.current) {
          setCaptionStatus("Mic Active — Listening...");
        }
      }, 3200);
    } catch {
      setCaptionStatus("Browser Speech Active");
    }
  };

  const handleLanguageChange = (newLang: string) => {
    setCaptionLang(newLang);
    captionLangRef.current = newLang;
    if (isListening) {
      startSpeechEngine(newLang);
    }
  };

  const toggleCaptions = () => {
    if (isListening) {
      stopSpeechEngine();
      channelRef.current?.postMessage({
        type: "live_caption",
        senderId: peerId,
        text: "",
      });
    } else {
      startSpeechEngine();
    }
  };

  const upsertRemotePeer = (
    remoteId: string,
    remoteName: string,
    stream?: MediaStream | null
  ) => {
    setRemotePeers((prev) => {
      const existing = prev.find((p) => p.id === remoteId);
      if (existing) {
        return prev.map((p) =>
          p.id === remoteId
            ? {
                ...p,
                username: remoteName || p.username,
                stream: stream !== undefined ? stream : p.stream,
              }
            : p
        );
      }
      return [
        ...prev,
        { id: remoteId, username: remoteName, stream: stream ?? null },
      ];
    });
  };

  const getOrCreatePeerConnection = (
    remoteId: string,
    remoteName: string,
    channel: BroadcastChannel,
    stream: MediaStream | null
  ) => {
    const old = peersMapRef.current[remoteId];
    if (old) old.close();

    const pc = new RTCPeerConnection();
    peersMapRef.current[remoteId] = pc;
    upsertRemotePeer(remoteId, remoteName);

    if (stream) {
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    }

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        channel.postMessage({
          type: "candidate",
          senderId: peerId,
          targetId: remoteId,
          candidate: event.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (event) => {
      const [remoteStream] = event.streams;
      if (remoteStream) {
        upsertRemotePeer(remoteId, remoteName, remoteStream);
      }
    };

    return pc;
  };

  useEffect(() => {
    if (!inMeeting) {
      stopAllMedia();
      return;
    }

    let cancelled = false;
    const initRoom = async () => {
      setMediaNotice("");
      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: true,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        if (localVideoRef.current) localVideoRef.current.srcObject = stream;
        setCamOn(true);
        setMicOn(true);
        setupAudioVisualizer(stream);
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          localStreamRef.current = stream;
          setCamOn(false);
          setMicOn(true);
          setupAudioVisualizer(stream);
          setMediaNotice(
            "Camera is in use by another tab — joined with Audio & Avatar mode."
          );
        } catch {
          setCamOn(false);
          setMicOn(false);
          setMediaNotice("Joined in Viewer/Chat mode (Hardware media busy).");
        }
      }

      const cleanRoom = extractCleanRoomCode(roomName);
      const channel = new BroadcastChannel(`smartmeet_room_${cleanRoom}`);
      channelRef.current = channel;

      channel.onmessage = async (e) => {
        const msg = e.data;
        if (msg.senderId === peerId) return;
        if (msg.targetId && msg.targetId !== peerId) return;

        if (msg.type === "join") {
          channel.postMessage({
            type: "sync_state",
            senderId: peerId,
            targetId: msg.senderId,
            transcripts: transcriptsRef.current,
            chatMessages: chatMessagesRef.current,
          });
          const pc = getOrCreatePeerConnection(
            msg.senderId,
            msg.username,
            channel,
            localStreamRef.current
          );
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          channel.postMessage({
            type: "offer",
            senderId: peerId,
            targetId: msg.senderId,
            username,
            sdp: offer,
          });
        } else if (msg.type === "sync_state") {
          if (msg.transcripts?.length) setTranscripts(msg.transcripts);
          if (msg.chatMessages?.length) setChatMessages(msg.chatMessages);
        } else if (msg.type === "offer") {
          const pc = getOrCreatePeerConnection(
            msg.senderId,
            msg.username,
            channel,
            localStreamRef.current
          );
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          channel.postMessage({
            type: "answer",
            senderId: peerId,
            targetId: msg.senderId,
            username,
            sdp: answer,
          });
        } else if (msg.type === "answer") {
          upsertRemotePeer(msg.senderId, msg.username);
          const pc = peersMapRef.current[msg.senderId];
          if (pc) {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          }
        } else if (msg.type === "candidate") {
          const pc = peersMapRef.current[msg.senderId];
          if (pc && msg.candidate) {
            await pc
              .addIceCandidate(new RTCIceCandidate(msg.candidate))
              .catch(() => {});
          }
        } else if (msg.type === "chat") {
          setChatMessages((prev) => [...prev, msg.payload]);
        } else if (msg.type === "transcript") {
          setTranscripts((prev) => [...prev, msg.payload]);
        } else if (msg.type === "live_caption") {
          setLiveCaption(msg.text);
        } else if (msg.type === "leave") {
          const pc = peersMapRef.current[msg.senderId];
          if (pc) pc.close();
          delete peersMapRef.current[msg.senderId];
          setRemotePeers((prev) => prev.filter((p) => p.id !== msg.senderId));
        }
      };

      channel.postMessage({
        type: "join",
        senderId: peerId,
        username,
      });
    };

    initRoom();
    return () => {
      cancelled = true;
      stopAllMedia();
    };
  }, [inMeeting, roomName, username, peerId]);

  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
  }, [camOn, screenSharing, remotePeers.length]);

  const toggleCamera = () => {
    if (!localStreamRef.current) return;
    const videoTracks = localStreamRef.current.getVideoTracks();
    if (videoTracks.length > 0) {
      const next = !camOn;
      videoTracks.forEach((t) => (t.enabled = next));
      setCamOn(next);
    }
  };

  const toggleMic = () => {
    if (!localStreamRef.current) return;
    const audioTracks = localStreamRef.current.getAudioTracks();
    if (audioTracks.length > 0) {
      const next = !micOn;
      audioTracks.forEach((t) => (t.enabled = next));
      setMicOn(next);
    }
  };

  const toggleScreenShare = async () => {
    if (screenSharing) {
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
      setScreenSharing(false);
      return;
    }
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
      });
      screenStreamRef.current = screenStream;
      setScreenSharing(true);
      setTimeout(() => {
        if (screenRef.current) screenRef.current.srcObject = screenStream;
      }, 100);
      screenStream.getVideoTracks()[0].onended = () => {
        setScreenSharing(false);
        screenStreamRef.current = null;
      };
    } catch {}
  };

  const addManualTranscript = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualNote.trim()) return;
    const time = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    pushTranscript({
      speaker: username,
      text: manualNote.trim(),
      timestamp: time,
      lang: captionLang,
    });
    setManualNote("");
  };

  const sendChatMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    const time = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    const payload = { sender: username, text: chatInput.trim(), time };
    setChatMessages((prev) => [...prev, payload]);
    channelRef.current?.postMessage({
      type: "chat",
      senderId: peerId,
      payload,
    });
    setChatInput("");
  };

  const deleteHistoryItem = async (id: string) => {
    try {
      await fetch(`http://127.0.0.1:8000/meetings/${id}`, {
        method: "DELETE",
      });
    } catch {}
    const updated = savedMeetings.filter((m) => m.id !== id);
    setSavedMeetings(updated);
    localStorage.setItem("smartmeet_history", JSON.stringify(updated));
    if (selectedHistory?.id === id) setSelectedHistory(null);
  };

  const generateAISummary = async () => {
    setIsAnalyzing(true);
    try {
      const res = await fetch("http://127.0.0.1:8000/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          room_name: roomName,
          transcripts: transcripts,
        }),
      });
      const data = await res.json();
      setAiResult(data);
      await fetchSavedMeetings();
    } catch {
      alert("Python AI Engine port 8000 par start nahi hai! start-all.bat run karo.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const askMeetingAI = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiQuestion.trim()) return;
    setIsAsking(true);
    try {
      const res = await fetch("http://127.0.0.1:8000/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: aiQuestion.trim(),
          transcripts: transcripts,
        }),
      });
      const data = await res.json();
      setAiAnswer(data.answer);
    } catch {
      setAiAnswer("Could not connect to AI Engine.");
    } finally {
      setIsAsking(false);
    }
  };

  const copyInviteLink = () => {
    const link = getInviteUrl();
    navigator.clipboard.writeText(link);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const downloadQrCard = async () => {
    const blob = await buildQrCardBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `SmartMeet_QR_${extractCleanRoomCode(roomName)}.png`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const shareQrAndLinkOnWhatsApp = async () => {
    const cleanRoom = extractCleanRoomCode(roomName);
    const link = getInviteUrl();
    const message = `Join my *SmartMeet AI* video meeting!\n\n👤 *Host:* ${username}\n🔑 *Room Code:* ${cleanRoom}\n🔗 *Join Link:* ${link}\n📷 *QR Scanner:* Scan the attached QR code card to join instantly!`;

    const qrBlob = await buildQrCardBlob();

    if (qrBlob && typeof navigator !== "undefined" && navigator.share) {
      const file = new File([qrBlob], `SmartMeet_QR_${cleanRoom}.png`, {
        type: "image/png",
      });
      const shareData = {
        title: "SmartMeet AI Meeting Invite",
        text: message,
        files: [file],
      };
      if (navigator.canShare && navigator.canShare(shareData)) {
        try {
          await navigator.share(shareData);
          return;
        } catch {}
      }
    }

    if (qrBlob && navigator.clipboard && typeof ClipboardItem !== "undefined") {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": qrBlob }),
        ]);
        setShareFeedback(
          "QR Image copied! Press Ctrl+V inside WhatsApp to attach the QR scanner with your link."
        );
        setTimeout(() => setShareFeedback(""), 7000);
      } catch {
        setShareFeedback(
          "WhatsApp opened with link! Click 'Download QR' if you also want to attach the PNG."
        );
        setTimeout(() => setShareFeedback(""), 7000);
      }
    }

    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, "_blank", "noopener,noreferrer");
  };

  const copySummaryText = () => {
    if (!aiResult) return;
    const text = `SmartMeet AI Summary (${roomName})\n• Summary: ${
      aiResult.summary
    }\n• Decisions: ${aiResult.decisions.join("; ")}\n• Action Items: ${aiResult.action_items.join(
      "; "
    )}`;
    navigator.clipboard.writeText(text);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  const downloadMoMReport = (
    targetRoom: string,
    analysis: AIAnalysis,
    logs: TranscriptEntry[]
  ) => {
    const content = `====================================================
SMARTMEET AI - MINUTES OF MEETING (MoM) REPORT
====================================================
Room Code     : ${targetRoom}
Generated On  : ${new Date().toLocaleString()}
Participants  : ${analysis.participants.join(", ") || username}
Meeting Tone  : ${analysis.sentiment}
Total Words   : ${analysis.word_count}

1. EXECUTIVE SUMMARY
----------------------------------------------------
${analysis.summary}

2. KEY DECISIONS
----------------------------------------------------
${analysis.decisions.map((d, i) => `${i + 1}. ${d}`).join("\n")}

3. ACTION ITEMS
----------------------------------------------------
${analysis.action_items.map((a, i) => `${i + 1}. ${a}`).join("\n")}

4. DEADLINES & RISKS
----------------------------------------------------
Deadlines : ${(analysis.deadlines || []).join(" | ")}
Blockers  : ${(analysis.blockers || []).join(" | ")}

5. SPEAKER CONTRIBUTION
----------------------------------------------------
${Object.entries(analysis.speaker_stats || {})
  .map(([spk, pct]) => `- ${spk}: ${pct}%`)
  .join("\n")}

6. FULL TRANSCRIPT LOG
----------------------------------------------------
${logs
  .map(
    (l) =>
      `[${l.timestamp}] [${getLangBadge(l.lang)}] ${l.speaker}: ${l.text}`
  )
  .join("\n")}
====================================================`;

    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `MoM_${targetRoom}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const createInstantRoom = () => {
    const randomCode =
      "meet-" + Math.random().toString(36).substring(2, 7).toLowerCase();
    setRoomName(randomCode);
  };

  const joinMeeting = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRoom = extractCleanRoomCode(roomName);
    if (!cleanRoom || !username.trim()) return;
    setRoomName(cleanRoom);
    setTranscripts([]);
    setChatMessages([]);
    setAiResult(null);
    setAiAnswer("");
    setInMeeting(true);
  };

  if (inMeeting) {
    const totalTiles = 1 + remotePeers.length + (screenSharing ? 1 : 0);
    const gridCols =
      totalTiles === 1
        ? "grid-cols-1"
        : totalTiles === 2
        ? "grid-cols-1 md:grid-cols-2"
        : "grid-cols-1 md:grid-cols-2 lg:grid-cols-3";

    const currentLangObj =
      CAPTION_LANGUAGES.find((l) => l.code === captionLang) ||
      CAPTION_LANGUAGES[0];

    const inviteUrl = getInviteUrl();
    const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=10&data=${encodeURIComponent(
      inviteUrl
    )}`;

    return (
      <div className="h-screen w-screen bg-zinc-950 flex flex-col overflow-hidden text-white">
        {showQrModal && (
          <div
            onClick={() => setShowQrModal(false)}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-zinc-900 border border-zinc-700 rounded-2xl p-6 max-w-sm w-full shadow-2xl space-y-4 text-center"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold flex items-center gap-2 text-indigo-300">
                  <QrCode className="w-4 h-4" />
                  QR Scanner & Invite Link
                </h3>
                <button
                  onClick={() => setShowQrModal(false)}
                  className="text-zinc-400 hover:text-white p-1 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="bg-white p-3 rounded-xl inline-block mx-auto shadow-md">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrImageUrl}
                  alt={`QR Code for room ${roomName}`}
                  width={220}
                  height={220}
                  className="rounded-lg"
                />
              </div>

              <div className="space-y-1">
                <p className="text-xs text-zinc-400">
                  Room Code:{" "}
                  <span className="font-mono font-semibold text-white">
                    {roomName}
                  </span>
                </p>
                <p className="text-[11px] text-zinc-500 break-all bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5">
                  {inviteUrl}
                </p>
              </div>

              {shareFeedback && (
                <div className="bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 text-[11px] px-3 py-2 rounded-xl">
                  {shareFeedback}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={copyInviteLink}
                  className="bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-medium py-2.5 rounded-xl flex items-center justify-center gap-1.5 transition"
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-emerald-300">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-indigo-400" />
                      <span>Copy Link</span>
                    </>
                  )}
                </button>

                <button
                  onClick={downloadQrCard}
                  className="bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-medium py-2.5 rounded-xl flex items-center justify-center gap-1.5 transition"
                >
                  <Download className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Download QR</span>
                </button>
              </div>

              <button
                onClick={shareQrAndLinkOnWhatsApp}
                className="w-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold py-3 rounded-xl flex items-center justify-center gap-2 transition"
              >
                <Share2 className="w-4 h-4" />
                <span>Send QR + Link on WhatsApp</span>
              </button>
            </div>
          </div>
        )}

        <header className="h-14 bg-zinc-900 border-b border-zinc-800 px-5 flex items-center justify-between shrink-0 gap-2 overflow-x-auto">
          <div className="flex items-center gap-2 font-semibold shrink-0">
            <Sparkles className="w-5 h-5 text-indigo-400" />
            <span>SmartMeet AI</span>
            <button
              onClick={copyInviteLink}
              title="Copy Invite Link"
              className="ml-1 text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-200 px-2.5 py-1 rounded-full border border-zinc-700 flex items-center gap-1.5 transition"
            >
              {copiedCode ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" />
                  <span className="text-emerald-300">Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3 text-indigo-400" />
                  <span>{roomName}</span>
                </>
              )}
            </button>

            <button
              onClick={() => setShowQrModal(true)}
              title="Show QR Code to Join"
              className="text-xs bg-zinc-800 hover:bg-zinc-700 text-indigo-300 px-2.5 py-1 rounded-full border border-zinc-700 flex items-center gap-1 transition"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>QR</span>
            </button>

            <button
              onClick={shareQrAndLinkOnWhatsApp}
              title="Send QR + Link on WhatsApp"
              className="text-xs bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 px-2.5 py-1 rounded-full border border-emerald-500/40 flex items-center gap-1 transition"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Send QR + Link</span>
            </button>

            <span className="text-xs bg-zinc-950 border border-zinc-800 text-zinc-400 px-2.5 py-1 rounded-full flex items-center gap-1">
              <Users className="w-3 h-3 text-indigo-400" />
              {1 + remotePeers.length}
            </span>
            <span className="text-xs bg-zinc-950 border border-zinc-800 text-zinc-400 px-2.5 py-1 rounded-full flex items-center gap-1">
              <Clock className="w-3 h-3 text-emerald-400" />
              {formatTimer(secondsElapsed)}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs">
              <Languages className="w-3.5 h-3.5 text-indigo-400" />
              <select
                value={captionLang}
                onChange={(e) => handleLanguageChange(e.target.value)}
                aria-label="Caption Language"
                className="bg-transparent text-zinc-200 focus:outline-none cursor-pointer"
              >
                {CAPTION_LANGUAGES.map((lang) => (
                  <option
                    key={lang.code}
                    value={lang.code}
                    className="bg-zinc-900 text-white"
                  >
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={toggleCaptions}
              className={`text-xs px-3 py-1.5 rounded-lg flex items-center gap-1.5 font-medium border transition ${
                isListening
                  ? "bg-red-500/20 text-red-300 border-red-500/40"
                  : "bg-zinc-800 text-zinc-200 border-zinc-700 hover:bg-zinc-700"
              }`}
            >
              <Subtitles className="w-3.5 h-3.5" />
              {isListening
                ? `Captions ON (${currentLangObj.badge})`
                : "Start Live Captions"}
            </button>

            <button
              onClick={() => setShowSidebar(!showSidebar)}
              className="text-xs px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium flex items-center gap-1.5 transition"
            >
              <Bot className="w-3.5 h-3.5" />
              {showSidebar ? "Hide Panel" : "AI & Chat"}
            </button>
          </div>
        </header>

        <div className="flex-1 flex overflow-hidden">
          <div className="flex-1 flex flex-col p-4 gap-4 relative overflow-hidden">
            {shareFeedback && (
              <div className="bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 text-xs px-4 py-2 rounded-xl flex items-center justify-between">
                <span>{shareFeedback}</span>
                <button
                  onClick={() => setShareFeedback("")}
                  className="text-emerald-300 hover:text-white ml-2"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {mediaNotice && (
              <div className="bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs px-4 py-2 rounded-xl">
                {mediaNotice}
              </div>
            )}
            {speechError && (
              <div className="bg-red-500/15 border border-red-500/40 text-red-200 text-xs px-4 py-2 rounded-xl">
                {speechError}
              </div>
            )}

            <div className={`flex-1 grid ${gridCols} gap-4 overflow-y-auto`}>
              {screenSharing && (
                <div className="relative bg-zinc-900 border border-indigo-500/40 rounded-2xl overflow-hidden flex items-center justify-center min-h-[200px]">
                  <video
                    ref={screenRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-contain bg-black"
                  />
                  <span className="absolute bottom-3 left-3 bg-indigo-600 text-white text-xs px-3 py-1 rounded-lg font-medium">
                    Your Screen Share
                  </span>
                </div>
              )}

              <div className="relative bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden flex items-center justify-center min-h-[200px]">
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover scale-x-[-1] ${
                    camOn ? "block" : "hidden"
                  }`}
                />
                {!camOn && (
                  <div className="flex flex-col items-center gap-3">
                    <div className="w-20 h-20 rounded-full bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-2xl font-bold text-indigo-300">
                      {username.charAt(0).toUpperCase()}
                    </div>
                    <span className="text-xs text-zinc-400">Camera is off</span>
                  </div>
                )}

                <div className="absolute bottom-3 left-3 bg-black/75 backdrop-blur-md border border-zinc-700 text-white text-xs px-3 py-1.5 rounded-lg flex items-center gap-2">
                  {micOn ? (
                    <Mic className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <MicOff className="w-3.5 h-3.5 text-red-400" />
                  )}
                  <span>{username} (You)</span>
                  {micOn && (
                    <div className="w-10 h-1.5 bg-zinc-700 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-400 transition-all duration-75"
                        style={{ width: `${Math.max(10, audioLevel)}%` }}
                      />
                    </div>
                  )}
                </div>
              </div>

              {remotePeers.map((peer) => (
                <RemoteVideoTile key={peer.id} peer={peer} />
              ))}
            </div>

            {(liveCaption || isListening) && (
              <div className="absolute bottom-20 left-1/2 -translate-x-1/2 bg-black/90 backdrop-blur-md border border-indigo-500/50 text-white px-5 py-2.5 rounded-2xl text-sm max-w-2xl text-center shadow-2xl pointer-events-none z-20">
                <div className="font-medium">
                  {liveCaption ||
                    `[${currentLangObj.badge}] ${username}: Speak now in ${currentLangObj.label}...`}
                </div>
                {captionStatus && (
                  <div className="text-[10px] text-emerald-400 mt-0.5">
                    ● {captionStatus}
                  </div>
                )}
              </div>
            )}

            <div className="h-14 flex items-center justify-center gap-3 shrink-0">
              <button
                onClick={toggleMic}
                className={`px-4 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2 border transition ${
                  micOn
                    ? "bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-white"
                    : "bg-red-600 hover:bg-red-500 border-red-500 text-white"
                }`}
              >
                {micOn ? (
                  <Mic className="w-4 h-4 text-emerald-400" />
                ) : (
                  <MicOff className="w-4 h-4" />
                )}
                {micOn ? "Mute" : "Unmute"}
              </button>

              <button
                onClick={toggleCamera}
                className={`px-4 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2 border transition ${
                  camOn
                    ? "bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-white"
                    : "bg-red-600 hover:bg-red-500 border-red-500 text-white"
                }`}
              >
                {camOn ? (
                  <Video className="w-4 h-4 text-emerald-400" />
                ) : (
                  <VideoOff className="w-4 h-4" />
                )}
                {camOn ? "Stop Video" : "Start Video"}
              </button>

              <button
                onClick={toggleScreenShare}
                className={`px-4 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2 border transition ${
                  screenSharing
                    ? "bg-indigo-600 border-indigo-500 text-white"
                    : "bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-white"
                }`}
              >
                <MonitorUp className="w-4 h-4" />
                {screenSharing ? "Stop Sharing" : "Share Screen"}
              </button>

              <button
                onClick={() => setInMeeting(false)}
                className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-500 text-white flex items-center gap-2 transition"
              >
                <PhoneOff className="w-4 h-4" />
                Leave
              </button>
            </div>
          </div>

          {showSidebar && (
            <aside className="w-96 bg-zinc-900 border-l border-zinc-800 flex flex-col shrink-0">
              <div className="p-3 border-b border-zinc-800 flex items-center justify-between gap-2">
                <div className="flex bg-zinc-950 p-1 rounded-lg border border-zinc-800">
                  <button
                    onClick={() => setSideTab("ai")}
                    className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition ${
                      sideTab === "ai"
                        ? "bg-indigo-600 text-white"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    <Bot className="w-3.5 h-3.5" />
                    AI Copilot
                  </button>
                  <button
                    onClick={() => setSideTab("chat")}
                    className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition ${
                      sideTab === "chat"
                        ? "bg-indigo-600 text-white"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Chat ({chatMessages.length})
                  </button>
                </div>

                {sideTab === "ai" && (
                  <div className="flex items-center gap-1.5">
                    {aiResult && (
                      <>
                        <button
                          onClick={copySummaryText}
                          title="Copy Formatted Summary"
                          className="text-xs bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 px-2 py-1.5 rounded-lg"
                        >
                          {copiedSummary ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-zinc-300" />
                          )}
                        </button>
                        <button
                          onClick={() =>
                            downloadMoMReport(roomName, aiResult, transcripts)
                          }
                          title="Download MoM"
                          className="text-xs bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5 text-indigo-400" />
                          MoM
                        </button>
                      </>
                    )}
                    <button
                      onClick={generateAISummary}
                      disabled={isAnalyzing}
                      className="text-xs bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-3 py-1.5 rounded-lg font-medium flex items-center gap-1"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {isAnalyzing ? "Analyzing..." : "Summarize"}
                    </button>
                  </div>
                )}
              </div>

              {sideTab === "ai" ? (
                <>
                  <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm">
                    {aiResult && (
                      <div className="bg-zinc-950 border border-indigo-500/30 rounded-xl p-3.5 space-y-3">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="bg-indigo-500/20 text-indigo-300 px-2 py-0.5 rounded-full">
                            {aiResult.sentiment}
                          </span>
                          <span className="text-zinc-400">
                            {aiResult.word_count} words
                          </span>
                        </div>

                        <div>
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-400 flex items-center gap-1.5 mb-1">
                            <FileText className="w-3.5 h-3.5" />
                            Executive Summary
                          </h3>
                          <p className="text-zinc-300 text-xs leading-relaxed">
                            {aiResult.summary}
                          </p>
                        </div>

                        {Object.keys(aiResult.speaker_stats || {}).length > 0 && (
                          <div>
                            <h3 className="text-xs font-semibold uppercase tracking-wider text-sky-400 flex items-center gap-1.5 mb-1">
                              <BarChart3 className="w-3.5 h-3.5" />
                              Speaker Contribution
                            </h3>
                            <div className="flex flex-wrap gap-1.5">
                              {Object.entries(aiResult.speaker_stats).map(
                                ([spk, pct]) => (
                                  <span
                                    key={spk}
                                    className="text-[11px] bg-zinc-900 border border-zinc-800 px-2 py-0.5 rounded-md text-zinc-300"
                                  >
                                    {spk}: <b>{pct}%</b>
                                  </span>
                                )
                              )}
                            </div>
                          </div>
                        )}

                        <div>
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5 mb-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Key Decisions
                          </h3>
                          <ul className="list-disc list-inside text-xs text-zinc-300 space-y-1">
                            {aiResult.decisions.map((d, idx) => (
                              <li key={idx}>{d}</li>
                            ))}
                          </ul>
                        </div>

                        <div>
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-400 flex items-center gap-1.5 mb-1">
                            <ListTodo className="w-3.5 h-3.5" />
                            Action Items
                          </h3>
                          <ul className="list-disc list-inside text-xs text-zinc-300 space-y-1">
                            {aiResult.action_items.map((a, idx) => (
                              <li key={idx}>{a}</li>
                            ))}
                          </ul>
                        </div>

                        <div className="grid grid-cols-1 gap-2 pt-1 border-t border-zinc-800">
                          <div>
                            <h4 className="text-[11px] font-semibold uppercase text-purple-400 flex items-center gap-1">
                              <CalendarClock className="w-3 h-3" />
                              Deadline Radar
                            </h4>
                            <p className="text-[11px] text-zinc-300">
                              {(aiResult.deadlines || []).join(" | ")}
                            </p>
                          </div>
                          <div>
                            <h4 className="text-[11px] font-semibold uppercase text-rose-400 flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" />
                              Blocker / Risk Radar
                            </h4>
                            <p className="text-[11px] text-zinc-300">
                              {(aiResult.blockers || []).join(" | ")}
                            </p>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="bg-zinc-950/90 border border-zinc-800 rounded-xl p-3 space-y-2">
                      <h3 className="text-xs font-semibold text-indigo-300 flex items-center gap-1.5">
                        <HelpCircle className="w-3.5 h-3.5" />
                        Ask AI About This Meeting
                      </h3>
                      <form onSubmit={askMeetingAI} className="flex gap-1.5">
                        <input
                          type="text"
                          placeholder="e.g., What deadline was decided?"
                          value={aiQuestion}
                          onChange={(e) => setAiQuestion(e.target.value)}
                          className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none focus:border-indigo-500"
                        />
                        <button
                          type="submit"
                          disabled={isAsking}
                          className="bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 rounded-lg text-xs font-medium"
                        >
                          Ask
                        </button>
                      </form>
                      {aiAnswer && (
                        <p className="text-xs text-emerald-300 bg-emerald-950/30 border border-emerald-500/20 rounded-lg p-2">
                          {aiAnswer}
                        </p>
                      )}
                    </div>

                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                        Shared Live Transcript ({transcripts.length})
                      </h3>
                      {transcripts.length === 0 ? (
                        <p className="text-xs text-zinc-500 italic">
                          Select English, Hindi, or Marathi above, click
                          &quot;Start Live Captions&quot; and speak, or type a
                          note below.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {transcripts.map((item, i) => (
                            <div
                              key={i}
                              className="bg-zinc-950/80 border border-zinc-800 rounded-lg p-2.5"
                            >
                              <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-0.5">
                                <span className="font-semibold text-indigo-300 flex items-center gap-1.5">
                                  {item.speaker}
                                  <span className="text-[10px] bg-zinc-800 text-zinc-300 px-1.5 py-0.2 rounded">
                                    {getLangBadge(item.lang)}
                                  </span>
                                </span>
                                <span>{item.timestamp}</span>
                              </div>
                              <p className="text-xs text-zinc-200">{item.text}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <form
                    onSubmit={addManualTranscript}
                    className="p-3 border-t border-zinc-800 flex gap-2"
                  >
                    <input
                      type="text"
                      placeholder={`Add note in ${currentLangObj.label}...`}
                      value={manualNote}
                      onChange={(e) => setManualNote(e.target.value)}
                      className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
                    />
                    <button
                      type="submit"
                      className="bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 rounded-lg text-xs font-medium"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </>
              ) : (
                <>
                  <div className="flex-1 overflow-y-auto p-4 space-y-2">
                    {chatMessages.length === 0 ? (
                      <p className="text-xs text-zinc-500 italic">
                        Messages sync across all tabs in this room!
                      </p>
                    ) : (
                      chatMessages.map((msg, idx) => (
                        <div
                          key={idx}
                          className="bg-zinc-950 border border-zinc-800 rounded-lg p-2.5"
                        >
                          <div className="flex justify-between text-[11px] text-zinc-400">
                            <span className="text-indigo-300 font-semibold">
                              {msg.sender}
                            </span>
                            <span>{msg.time}</span>
                          </div>
                          <p className="text-xs text-zinc-200 mt-1">{msg.text}</p>
                        </div>
                      ))
                    )}
                  </div>
                  <form
                    onSubmit={sendChatMessage}
                    className="p-3 border-t border-zinc-800 flex gap-2"
                  >
                    <input
                      type="text"
                      placeholder="Send a room message..."
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
                    />
                    <button
                      type="submit"
                      className="bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 rounded-lg text-xs font-medium"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </>
              )}
            </aside>
          )}
        </div>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-white flex flex-col items-center justify-center p-6">
      <div className="max-w-4xl w-full grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
        <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-8 shadow-2xl">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-3 bg-indigo-600/20 border border-indigo-500/30 rounded-xl">
              <Video className="w-7 h-7 text-indigo-400" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
                SmartMeet AI
                <span className="text-xs font-medium bg-indigo-500/20 text-indigo-300 px-2 py-0.5 rounded-full">
                  Mesh WebRTC + AI
                </span>
              </h1>
              <p className="text-sm text-zinc-400">
                Multi-tab intelligent video conferencing
              </p>
            </div>
          </div>

          <form onSubmit={joinMeeting} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-zinc-300 mb-1.5">
                Your Display Name
              </label>
              <input
                type="text"
                required
                placeholder="e.g., Divya Shelar"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-4 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-sm font-medium text-zinc-300">
                  Meeting Room Code
                </label>
                <button
                  type="button"
                  onClick={createInstantRoom}
                  className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  Generate Room Code
                </button>
              </div>
              <input
                type="text"
                required
                placeholder="e.g., meet-mca01"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                className="w-full px-4 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <button
              type="submit"
              className="w-full mt-2 bg-indigo-600 hover:bg-indigo-500 text-white font-medium py-3 rounded-xl flex items-center justify-center gap-2 transition"
            >
              <Users className="w-4 h-4" />
              Join / Start Meeting
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>

        <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-6 shadow-2xl">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <History className="w-4 h-4 text-indigo-400" />
              Saved Meetings History
            </h2>
            <span className="text-xs text-zinc-400">
              {savedMeetings.length} saved
            </span>
          </div>

          {savedMeetings.length === 0 ? (
            <p className="text-xs text-zinc-500 py-8 text-center">
              No saved meetings yet. Join a room and click &quot;Summarize&quot;
              to archive meeting insights here.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {savedMeetings.map((m) => (
                <div
                  key={m.id}
                  onClick={() => setSelectedHistory(m)}
                  className={`p-3 rounded-xl border cursor-pointer transition ${
                    selectedHistory?.id === m.id
                      ? "bg-indigo-950/40 border-indigo-500/50"
                      : "bg-zinc-950 border-zinc-800 hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-indigo-300">
                      {m.roomName}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteHistoryItem(m.id);
                      }}
                      className="text-zinc-500 hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-0.5">{m.date}</p>
                  <p className="text-xs text-zinc-300 mt-1.5 line-clamp-2">
                    {m.analysis.summary}
                  </p>
                </div>
              ))}
            </div>
          )}

          {selectedHistory && (
            <div className="mt-4 pt-4 border-t border-zinc-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-emerald-400">
                  Selected: {selectedHistory.roomName}
                </span>
                <button
                  onClick={() =>
                    downloadMoMReport(
                      selectedHistory.roomName,
                      selectedHistory.analysis,
                      selectedHistory.transcripts
                    )
                  }
                  className="text-xs bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 rounded-lg flex items-center gap-1"
                >
                  <Download className="w-3 h-3" />
                  Download MoM
                </button>
              </div>
              <p className="text-xs text-zinc-300">
                <b>Decisions:</b> {selectedHistory.analysis.decisions.join(" | ")}
              </p>
              <p className="text-xs text-zinc-300">
                <b>Actions:</b> {selectedHistory.analysis.action_items.join(" | ")}
              </p>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}