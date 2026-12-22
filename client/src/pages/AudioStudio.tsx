import React, { useEffect, useRef, useState } from 'react';
import { Download, Mic, MicOff, Play, RotateCcw, Square, Volume2, Radio, Sparkles } from 'lucide-react';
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
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  }
}

export function AudioStudio({
  providers = [],
  onSaveHistory,
}: {
  providers?: ProviderInfo[];
  onSaveHistory: (item: Omit<HistoryItem, 'id' | 'timestamp'>) => void;
}) {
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
  const recRef = useRef<SpeechRecognitionInstance | null>(null);

  // Raw Microphone Recording (MediaRecorder) + ElevenLabs STT
  const [recording, setRecording] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // TTS (Browser SpeechSynthesis OR ElevenLabs)
  const [ttsEngine, setTtsEngine] = useState<'browser' | 'elevenlabs'>('browser');
  const [ttsText, setTtsText] = useState(
    'Welcome to OMNIA AI. One Intelligence, Every Model, Every Modality. Audio Studio supports both browser-native speech and ElevenLabs neural voices.'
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
      recRef.current?.stop();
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

  const startListening = () => {
    if (!recognitionCtor) return;
    setSttError(null);
    const rec = new recognitionCtor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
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
      setSttError(
        event.error === 'not-allowed'
          ? 'Microphone permission denied. Allow microphone access in your browser site settings.'
          : `Speech recognition error: ${event.error}`
      );
      setListening(false);
    };
    rec.onend = () => {
      setListening(false);
      setInterim('');
    };
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch (err) {
      setSttError(err instanceof Error ? err.message : 'Unable to start microphone dictation.');
    }
  };

  const stopListening = () => {
    recRef.current?.stop();
    setListening(false);
    setInterim('');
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
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' });
        if (recordedUrl) URL.revokeObjectURL(recordedUrl);
        setRecordedBlob(blob);
        setRecordedUrl(URL.createObjectURL(blob));
      };
      mediaRecRef.current = mr;
      mr.start();
      setRecording(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Microphone permission denied.';
      setRecError(
        /denied|permission|notallowed/i.test(msg)
          ? 'Microphone permission denied. Please grant access in your browser address bar settings.'
          : msg
      );
    }
  };

  const stopMicRecording = () => {
    mediaRecRef.current?.stop();
    setRecording(false);
  };

  const handleTranscribeRecording = async () => {
    if (!recordedBlob || transcribing) return;
    setRecError(null);
    setTranscribing(true);
    try {
      const ext = recordedBlob.type.includes('mp4') ? 'm4a' : recordedBlob.type.includes('ogg') ? 'ogg' : 'webm';
      const res = await omniaApi.transcribeElevenLabs(recordedBlob, `recording.${ext}`);
      setTranscript((prev) => `${prev}${prev ? ' ' : ''}${res.text}`);
      onSaveHistory({
        type: 'audio',
        title: `ElevenLabs Scribe (${formatLatency(res.latencyMs)})`,
        prompt: 'Uploaded Microphone Recording',
        responsePreview: res.text.slice(0, 140),
        meta: { provider: 'ElevenLabs', model: res.model, latencyMs: res.latencyMs },
        payload: res,
      });
    } catch (err) {
      setRecError(err instanceof Error ? err.message : 'ElevenLabs STT transcription failed.');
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
        {/* Speech-to-Text + Raw Mic Recording */}
        <GlassCard className="space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
                <Mic className="h-5 w-5 text-cyan-400" />
                Speech Recognition & Recording
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Use live browser dictation (no key) or record raw audio for playback and ElevenLabs Scribe STT.
              </p>
            </div>
            <Badge tone={sttSupported ? 'emerald' : 'amber'}>
              {sttSupported ? 'STT Supported' : 'Not Supported'}
            </Badge>
          </div>

          {!sttSupported && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              Your current browser does not expose the Web Speech Recognition API. Chrome and Edge provide full support.
            </div>
          )}

          {sttError && <ErrorBanner title="Dictation error" message={sttError} />}

          <div className="flex flex-wrap gap-2">
            {listening ? (
              <Button variant="danger" onClick={stopListening} icon={<MicOff className="h-4 w-4" />}>
                Stop Dictation
              </Button>
            ) : (
              <Button onClick={startListening} disabled={!sttSupported} icon={<Mic className="h-4 w-4" />}>
                Live Dictation
              </Button>
            )}
            <Button
              variant="secondary"
              disabled={!transcript}
              onClick={() => setTtsText(transcript)}
              icon={<Volume2 className="h-4 w-4" />}
            >
              Send to TTS
            </Button>
            <Button
              variant="ghost"
              disabled={!transcript}
              onClick={() => setTranscript('')}
              icon={<RotateCcw className="h-4 w-4" />}
            >
              Clear
            </Button>
          </div>

          <div className="min-h-[140px] rounded-xl border border-white/[0.08] bg-obsidian-950/70 p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {listening && <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />}
                Live Captions & Transcript
              </span>
              {transcript && <CopyButton text={transcript} />}
            </div>
            {transcript || interim ? (
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
                {transcript}
                <span className="text-cyan-300/75">{interim}</span>
              </p>
            ) : (
              <p className="text-xs text-slate-500">
                {listening ? 'Listening... speak into your microphone.' : 'Click "Live Dictation" or record raw audio below.'}
              </p>
            )}
          </div>

          {/* Raw Microphone Recording + Playback + ElevenLabs STT */}
          <div className="space-y-3 rounded-xl border border-white/[0.08] bg-obsidian-900/60 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-xs font-semibold text-white">
                <Radio className="h-4 w-4 text-violet-300" />
                Raw Audio Recorder (MediaRecorder)
              </span>
              <Badge tone={elevenlabs?.configured ? 'emerald' : 'slate'}>
                {elevenlabs?.configured ? 'ElevenLabs STT Ready' : 'Scribe key unset'}
              </Badge>
            </div>
            {recError && <ErrorBanner title="Recording / STT error" message={recError} />}
            <div className="flex flex-wrap gap-2">
              {recording ? (
                <Button variant="danger" size="sm" onClick={stopMicRecording} icon={<Square className="h-3.5 w-3.5" />}>
                  Stop Recording
                </Button>
              ) : (
                <Button variant="secondary" size="sm" onClick={() => void startMicRecording()} icon={<Mic className="h-3.5 w-3.5" />}>
                  Record Mic
                </Button>
              )}
              {recordedBlob && (
                <Button
                  size="sm"
                  loading={transcribing}
                  onClick={() => void handleTranscribeRecording()}
                  icon={<Sparkles className="h-3.5 w-3.5" />}
                >
                  Transcribe (ElevenLabs)
                </Button>
              )}
            </div>
            {recordedUrl && (
              <audio src={recordedUrl} controls className="w-full" />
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
                  hint="Add ELEVENLABS_API_KEY in root .env and restart the backend, or switch back to Browser Speech."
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
