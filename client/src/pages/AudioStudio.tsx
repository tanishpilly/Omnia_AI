import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  Mic,
  MicOff,
  Play,
  Radio,
  RotateCcw,
  Sparkles,
  Square,
  UploadCloud,
  Volume2,
} from 'lucide-react';
import type { ElevenLabsVoice, HistoryItem, ProviderInfo } from '../types/omnia';
import { omniaApi } from '../lib/api';
import { formatLatency } from '../lib/format';
import { GlassCard } from '../components/ui/GlassCard';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { CopyButton, ErrorBanner } from '../components/ui/Feedback';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  [index: number]: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: { length: number; [index: number]: SpeechRecognitionResultLike };
}
interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  }
}

function mapSpeechRecognitionError(code: string): string {
  switch (code) {
    case 'network':
      return 'Browser Web Speech API could not reach its cloud speech service ("network" error). Use the Record Audio → Transcribe (Groq Whisper) panel below — it runs reliably through the OMNIA AI backend.';
    case 'not-allowed':
      return 'Microphone permission was denied. Allow microphone access in your browser site settings and retry.';
    case 'service-not-allowed':
      return 'Speech recognition service is blocked by this browser or policy. Use Record Audio → Transcribe (Groq Whisper) below instead.';
    case 'audio-capture':
      return 'No working microphone was detected. Check your input device and retry.';
    case 'no-speech':
      return 'No speech was detected. Speak clearly closer to the microphone and try again.';
    case 'aborted':
      return 'Dictation session was stopped.';
    default:
      return `Speech recognition error (${code}). You can use Record Audio → Transcribe (Groq Whisper) below as a reliable alternative.`;
  }
}

export function AudioStudio({
  providers = [],
  onSaveHistory,
}: {
  providers?: ProviderInfo[];
  onSaveHistory: (item: Omit<HistoryItem, 'id' | 'timestamp'>) => void;
}) {
  const groq = providers.find((p) => p.id === 'groq');
  const elevenlabs = providers.find((p) => p.id === 'elevenlabs');
  const recognitionCtor =
    typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : undefined;
  const sttSupported = Boolean(recognitionCtor);
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const mediaRecSupported = typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined';

  // Browser Web Speech STT
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interim, setInterim] = useState('');
  const [sttError, setSttError] = useState<string | null>(null);
  const [sttMeta, setSttMeta] = useState<{ provider: string; model: string; latencyMs: number } | null>(null);
  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const activeSessionRef = useRef(false);

  // Raw Microphone Recording (MediaRecorder) + Upload + Cloud STT (Groq Whisper / ElevenLabs Scribe)
  const [sttProvider, setSttProvider] = useState<'groq' | 'elevenlabs'>(
    groq?.configured || !elevenlabs?.configured ? 'groq' : 'elevenlabs'
  );
  const [recording, setRecording] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedName, setRecordedName] = useState('recording.webm');
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // TTS (Browser SpeechSynthesis OR ElevenLabs)
  const [ttsEngine, setTtsEngine] = useState<'browser' | 'elevenlabs'>('browser');
  const [ttsText, setTtsText] = useState(
    'Welcome to OMNIA AI. One Intelligence, Every Model, Every Modality. Audio Studio supports browser speech, Groq Whisper transcription, and ElevenLabs neural voices.'
  );
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoice, setSelectedVoice] = useState('');
  const [elVoices, setElVoices] = useState<ElevenLabsVoice[]>([]);
  const [selectedElVoice, setSelectedElVoice] = useState('');
  const [elLoading, setElLoading] = useState(false);
  const [elAudioUrl, setElAudioUrl] = useState<string | null>(null);
  const [elMeta, setElMeta] = useState<{ model: string; latencyMs: number } | null>(null);
  const [elError, setElError] = useState<string | null>(null);
  const [rate, setRate] = useState(1);
  const [pitch, setPitch] = useState(1);
  const [speaking, setSpeaking] = useState(false);
  const [activeCaption, setActiveCaption] = useState('');

  useEffect(() => {
    if (!ttsSupported) return;
    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      setVoices(list);
      if (!selectedVoice && list.length > 0) {
        const eng = list.find((v) => v.lang.startsWith('en')) || list[0];
        setSelectedVoice(eng.name);
      }
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.cancel();
      if (recRef.current) {
        try {
          recRef.current.abort();
        } catch {
          // ignore cleanup errors
        }
        recRef.current = null;
      }
      activeSessionRef.current = false;
      mediaRecRef.current?.stream?.getTracks().forEach((t) => t.stop());
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
      if (elAudioUrl) URL.revokeObjectURL(elAudioUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ttsSupported]);

  useEffect(() => {
    if (!elevenlabs?.configured) return;
    omniaApi
      .getElevenLabsVoices()
      .then((res) => {
        setElVoices(res.voices);
        if (res.voices.length > 0) setSelectedElVoice(res.voices[0].id);
      })
      .catch(() => {
        // Leave voice list empty gracefully; user sees error on TTS call
      });
  }, [elevenlabs?.configured]);

  const stopListening = () => {
    activeSessionRef.current = false;
    const rec = recRef.current;
    recRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // already stopped
      }
    }
    setListening(false);
    setInterim('');
  };

  const startListening = () => {
    if (!recognitionCtor || activeSessionRef.current) return;
    setSttError(null);
    stopListening();

    const rec = new recognitionCtor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    activeSessionRef.current = true;
    recRef.current = rec;

    rec.onresult = (event) => {
      let interimBuf = '';
      let finalBuf = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const chunk = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) finalBuf += `${chunk} `;
        else interimBuf += chunk;
      }
      if (finalBuf) {
        setTranscript((prev) => {
          const next = `${prev}${finalBuf}`;
          onSaveHistory({
            type: 'audio',
            title: 'Voice Dictation Transcript',
            prompt: 'Browser Web Speech Recognition',
            responsePreview: next.slice(0, 140),
            payload: { transcript: next },
          });
          return next;
        });
      }
      setInterim(interimBuf);
    };

    rec.onerror = (event) => {
      const code = event?.error || 'unknown';
      if (code !== 'aborted') {
        setSttError(mapSpeechRecognitionError(code));
      }
      stopListening();
    };

    rec.onend = () => {
      activeSessionRef.current = false;
      recRef.current = null;
      setListening(false);
      setInterim('');
    };

    try {
      rec.start();
      setListening(true);
    } catch (err) {
      stopListening();
      setSttError(err instanceof Error ? err.message : 'Unable to start microphone dictation.');
    }
  };

  const startMicRecording = async () => {
    setRecError(null);
    if (!navigator.mediaDevices?.getUserMedia || !mediaRecSupported) {
      setRecError('MediaRecorder microphone capture is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const mime = mr.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
        if (recordedUrl) URL.revokeObjectURL(recordedUrl);
        setRecordedBlob(blob);
        setRecordedName(`recording.${ext}`);
        setRecordedUrl(URL.createObjectURL(blob));
      };
      mediaRecRef.current = mr;
      mr.start();
      setRecording(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Microphone permission denied.';
      setRecError(
        /denied|permission|notallowed/i.test(msg)
          ? 'Microphone permission denied. Please grant microphone access in your browser address bar settings.'
          : msg
      );
    }
  };

  const stopMicRecording = () => {
    mediaRecRef.current?.stop();
    setRecording(false);
  };

  const handleAudioFileUpload = (file: File | null) => {
    setRecError(null);
    if (!file) return;
    if (!file.type.startsWith('audio/') && file.type !== 'video/webm') {
      setRecError(`Unsupported file type "${file.type || 'unknown'}". Upload MP3, WAV, M4A, OGG, FLAC, or WebM audio.`);
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setRecError('Audio file exceeds the 15 MB limit. On Vercel serverless, keep uploads under 4.5 MB.');
      return;
    }
    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    setRecordedBlob(file);
    setRecordedName(file.name);
    setRecordedUrl(URL.createObjectURL(file));
  };

  const handleTranscribeRecording = async () => {
    if (!recordedBlob || transcribing) return;
    setRecError(null);
    setTranscribing(true);
    try {
      const res = await omniaApi.transcribeAudio(recordedBlob, recordedName, sttProvider);
      setTranscript((prev) => `${prev}${prev ? ' ' : ''}${res.text}`);
      setSttMeta({ provider: res.providerName, model: res.model, latencyMs: res.latencyMs });
      onSaveHistory({
        type: 'audio',
        title: `${res.providerName} STT (${formatLatency(res.latencyMs)})`,
        prompt: recordedName,
        responsePreview: res.text.slice(0, 140),
        meta: { provider: res.providerName, model: res.model, latencyMs: res.latencyMs },
        payload: res,
      });
    } catch (err) {
      setRecError(err instanceof Error ? err.message : 'Speech-to-text transcription failed.');
    } finally {
      setTranscribing(false);
    }
  };

  const handleSpeakBrowser = () => {
    if (!ttsSupported || !ttsText.trim()) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(ttsText.trim());
    const voice = voices.find((v) => v.name === selectedVoice);
    if (voice) utterance.voice = voice;
    utterance.rate = rate;
    utterance.pitch = pitch;
    setActiveCaption(ttsText.trim());
    utterance.onstart = () => setSpeaking(true);
    utterance.onboundary = (event) => {
      const slice = ttsText.trim().slice(Math.max(0, event.charIndex - 24), event.charIndex + 80);
      setActiveCaption(slice);
    };
    utterance.onend = () => {
      setSpeaking(false);
      setActiveCaption('');
    };
    utterance.onerror = () => {
      setSpeaking(false);
      setActiveCaption('');
    };
    window.speechSynthesis.speak(utterance);
  };

  const handleSpeakElevenLabs = async () => {
    if (!ttsText.trim() || elLoading) return;
    setElError(null);
    setElLoading(true);
    try {
      const { blob, model, latencyMs } = await omniaApi.synthesizeElevenLabs({
        text: ttsText.trim(),
        voiceId: selectedElVoice || undefined,
      });
      if (elAudioUrl) URL.revokeObjectURL(elAudioUrl);
      const url = URL.createObjectURL(blob);
      setElAudioUrl(url);
      setElMeta({ model, latencyMs });
      onSaveHistory({
        type: 'audio',
        title: `ElevenLabs TTS (${model})`,
        prompt: ttsText.trim().slice(0, 120),
        responsePreview: `Generated MP3 audio in ${formatLatency(latencyMs)}`,
        meta: { provider: 'ElevenLabs', model, latencyMs },
        payload: { text: ttsText.trim(), model, latencyMs },
      });
    } catch (err) {
      setElError(err instanceof Error ? err.message : 'ElevenLabs TTS failed.');
    } finally {
      setElLoading(false);
    }
  };

  const handleStopSpeak = () => {
    if (!ttsSupported) return;
    window.speechSynthesis.cancel();
    setSpeaking(false);
    setActiveCaption('');
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Speech-to-Text: Reliable Record + Groq Whisper / ElevenLabs Scribe + Browser Live Dictation */}
        <GlassCard className="space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
                <Mic className="h-5 w-5 text-cyan-400" />
                Speech-to-Text (STT)
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Record audio for reliable cloud transcription via <strong className="text-slate-200">Groq Whisper</strong> or <strong className="text-slate-200">ElevenLabs Scribe</strong>, or try live browser dictation.
              </p>
            </div>
            <Badge tone={groq?.configured || elevenlabs?.configured ? 'emerald' : 'amber'}>
              {groq?.configured ? 'Whisper Ready' : elevenlabs?.configured ? 'Scribe Ready' : 'Key Needed'}
            </Badge>
          </div>

          {/* Primary Reliable Workflow: Record / Upload -> Play -> Transcribe */}
          <div className="space-y-3 rounded-xl border border-cyan-500/25 bg-obsidian-900/75 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-xs font-semibold text-white">
                <Radio className="h-4 w-4 text-cyan-300" />
                1. Record or Upload → 2. Play → 3. Transcribe
              </span>
              <select
                value={sttProvider}
                onChange={(e) => setSttProvider(e.target.value as 'groq' | 'elevenlabs')}
                className="rounded-lg border border-white/10 bg-obsidian-950 px-2 py-1 text-[11px] text-slate-200"
              >
                <option value="groq">Groq Whisper ({groq?.configured ? 'Ready' : 'Key unset'})</option>
                <option value="elevenlabs">ElevenLabs Scribe ({elevenlabs?.configured ? 'Ready' : 'Key unset'})</option>
              </select>
            </div>

            {recError && <ErrorBanner title="Recording / Transcription error" message={recError} />}

            <div className="flex flex-wrap items-center gap-2">
              {recording ? (
                <Button variant="danger" size="sm" onClick={stopMicRecording} icon={<Square className="h-3.5 w-3.5" />}>
                  Stop Recording
                </Button>
              ) : (
                <Button size="sm" onClick={() => void startMicRecording()} icon={<Mic className="h-3.5 w-3.5" />}>
                  Record Mic
                </Button>
              )}

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-omnia-cyan/40">
                <UploadCloud className="h-3.5 w-3.5" />
                Upload Audio
                <input
                  type="file"
                  accept="audio/*,video/webm"
                  className="hidden"
                  onChange={(e) => handleAudioFileUpload(e.target.files?.[0] || null)}
                />
              </label>

              {recordedBlob && (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={transcribing}
                  onClick={() => void handleTranscribeRecording()}
                  icon={<Sparkles className="h-3.5 w-3.5" />}
                >
                  Transcribe ({sttProvider === 'groq' ? 'Whisper' : 'Scribe'})
                </Button>
              )}
            </div>

            {recordedUrl && (
              <div className="space-y-1.5">
                <audio src={recordedUrl} controls className="w-full" />
                <p className="text-[11px] text-slate-400">
                  Ready: <code className="text-slate-200">{recordedName}</code> ({Math.max(1, Math.round((recordedBlob?.size || 0) / 1024))} KB)
                </p>
              </div>
            )}
          </div>

          {/* Optional Browser Live Dictation */}
          <div className="space-y-2.5 rounded-xl border border-white/[0.07] bg-obsidian-900/40 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">Browser Live Dictation (Web Speech API)</span>
              <Badge tone={sttSupported ? 'slate' : 'amber'}>
                {sttSupported ? 'API Available' : 'Not Supported'}
              </Badge>
            </div>
            {sttError && <ErrorBanner title="Live dictation unavailable" message={sttError} />}
            <div className="flex flex-wrap gap-2">
              {listening ? (
                <Button variant="danger" size="sm" onClick={stopListening} icon={<MicOff className="h-3.5 w-3.5" />}>
                  Stop Dictation
                </Button>
              ) : (
                <Button variant="secondary" size="sm" onClick={startListening} disabled={!sttSupported} icon={<Mic className="h-3.5 w-3.5" />}>
                  Start Live Dictation
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                disabled={!transcript}
                onClick={() => setTtsText(transcript)}
                icon={<Volume2 className="h-3.5 w-3.5" />}
              >
                Send to TTS
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={!transcript}
                onClick={() => {
                  setTranscript('');
                  setSttMeta(null);
                }}
                icon={<RotateCcw className="h-3.5 w-3.5" />}
              >
                Clear
              </Button>
            </div>
          </div>

          {/* Transcript Output */}
          <div className="min-h-[120px] rounded-xl border border-white/[0.08] bg-obsidian-950/70 p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {listening && <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />}
                Transcript & Live Captions
              </span>
              <div className="flex items-center gap-2">
                {sttMeta && (
                  <Badge tone="cyan">
                    {sttMeta.provider} • {sttMeta.model} • {formatLatency(sttMeta.latencyMs)}
                  </Badge>
                )}
                {transcript && <CopyButton text={transcript} />}
              </div>
            </div>
            {transcript || interim ? (
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
                {transcript}
                <span className="text-cyan-300/75">{interim}</span>
              </p>
            ) : (
              <p className="text-xs text-slate-500">
                {listening ? 'Listening... speak into your microphone.' : 'Record or upload audio above, then click Transcribe.'}
              </p>
            )}
          </div>
        </GlassCard>

        {/* Text-to-Speech (Browser & ElevenLabs) */}
        <GlassCard className="space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
                <Volume2 className="h-5 w-5 text-violet-400" />
                Text-to-Speech (TTS)
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Choose zero-key browser SpeechSynthesis or neural ElevenLabs MP3 synthesis.
              </p>
            </div>
            <Badge tone={ttsEngine === 'elevenlabs' ? (elevenlabs?.configured ? 'emerald' : 'amber') : ttsSupported ? 'emerald' : 'amber'}>
              {ttsEngine === 'elevenlabs'
                ? elevenlabs?.configured
                  ? 'ElevenLabs Ready'
                  : 'Key Needed'
                : ttsSupported
                  ? 'Browser Supported'
                  : 'Not Supported'}
            </Badge>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setTtsEngine('browser')}
              className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                ttsEngine === 'browser'
                  ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                  : 'border-white/10 bg-obsidian-900/60 text-slate-400'
              }`}
            >
              Browser Speech (Free)
            </button>
            <button
              type="button"
              onClick={() => setTtsEngine('elevenlabs')}
              className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                ttsEngine === 'elevenlabs'
                  ? 'border-violet-400/50 bg-violet-500/15 text-violet-200'
                  : 'border-white/10 bg-obsidian-900/60 text-slate-400'
              }`}
            >
              ElevenLabs Neural TTS
            </button>
          </div>

          <textarea
            rows={5}
            value={ttsText}
            onChange={(e) => setTtsText(e.target.value)}
            placeholder="Enter text to synthesize..."
            className="omnia-input resize-none"
          />

          {ttsEngine === 'browser' ? (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-xs text-slate-400">Browser Voice</label>
                  <select
                    value={selectedVoice}
                    onChange={(e) => setSelectedVoice(e.target.value)}
                    className="omnia-input text-xs"
                  >
                    {voices.map((v) => (
                      <option key={v.name} value={v.name}>
                        {v.name} ({v.lang})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Speed: {rate.toFixed(1)}x</label>
                  <input
                    type="range"
                    min={0.5}
                    max={2}
                    step={0.1}
                    value={rate}
                    onChange={(e) => setRate(Number(e.target.value))}
                    className="w-full accent-cyan-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Pitch: {pitch.toFixed(1)}</label>
                  <input
                    type="range"
                    min={0.5}
                    max={1.8}
                    step={0.1}
                    value={pitch}
                    onChange={(e) => setPitch(Number(e.target.value))}
                    className="w-full accent-violet-400"
                  />
                </div>
                <div className="flex items-end gap-2">
                  {speaking ? (
                    <Button variant="danger" onClick={handleStopSpeak} className="w-full" icon={<Square className="h-4 w-4" />}>
                      Stop
                    </Button>
                  ) : (
                    <Button
                      onClick={handleSpeakBrowser}
                      disabled={!ttsSupported || !ttsText.trim()}
                      className="w-full"
                      icon={<Play className="h-4 w-4" />}
                    >
                      Play
                    </Button>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-violet-500/20 bg-obsidian-950/75 p-3.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-violet-300">Playback Caption</div>
                <p className="mt-1 min-h-[20px] text-sm text-slate-200">
                  {activeCaption || (speaking ? 'Speaking...' : 'Captions appear here during playback.')}
                </p>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              {elVoices.length > 0 && (
                <div>
                  <label className="mb-1 block text-xs text-slate-400">ElevenLabs Voice</label>
                  <select
                    value={selectedElVoice}
                    onChange={(e) => setSelectedElVoice(e.target.value)}
                    className="omnia-input text-xs"
                  >
                    {elVoices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.category})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {elError && (
                <ErrorBanner
                  message={elError}
                  hint="Add ELEVENLABS_API_KEY in Vercel / server .env, or switch back to Browser Speech."
                />
              )}

              <Button
                onClick={() => void handleSpeakElevenLabs()}
                loading={elLoading}
                disabled={!ttsText.trim()}
                className="w-full"
                icon={<Sparkles className="h-4 w-4" />}
              >
                Synthesize with ElevenLabs
              </Button>

              {elAudioUrl && (
                <div className="space-y-2 rounded-xl border border-violet-500/25 bg-obsidian-950/70 p-3.5">
                  <audio src={elAudioUrl} controls className="w-full" />
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>
                      {elMeta?.model} • {formatLatency(elMeta?.latencyMs)}
                    </span>
                    <a
                      href={elAudioUrl}
                      download="omnia-elevenlabs.mp3"
                      className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
                    >
                      <Download className="h-3.5 w-3.5" /> Save MP3
                    </a>
                  </div>
                </div>
              )}
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
