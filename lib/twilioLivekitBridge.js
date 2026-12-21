'use strict';

const { mulawToPcm16, pcm16ToMulaw, upsample8kTo16k, downsampleTo8k } = require('./mulaw');

let rtcModule = null;
function loadRtc() {
  if (!rtcModule) {
    rtcModule = require('@livekit/rtc-node');
  }
  return rtcModule;
}

const INPUT_SAMPLE_RATE = 16000; // Push 16 kHz mono PCM to LiveKit (ideal for S2S STT/VAD)
const OUTPUT_SAMPLE_RATE = 8000; // Twilio Media Streams require 8 kHz mono G.711 mu-law
const TWILIO_CHUNK_BYTES = 160;  // 20 ms at 8 kHz mu-law (1 byte per sample)
const LIVEKIT_FRAME_SAMPLES = 320; // 20 ms at 16 kHz PCM16

/**
 * Create a live Ravan.ai web_call room pointing to the exact Website Riya Agent.
 */
async function createWebsiteRiyaRoom(config, aboutSummary) {
  const payload = {
    agent_id: config.agentId,
    type: 'web_call',
    prompt_dynamic_variables: {
      agent_name: config.assistantName,
      company_name: 'Fuerte Developers',
      assistant_name: config.assistantName,
      company: 'Fuerte Developers',
      brand: 'Fuerte Developers',
      about_company: aboutSummary
    }
  };

  const res = await fetch(`https://${config.apiHost}/api/v1/calling/create-call`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Key': config.apiKey,
      'Origin': 'https://www.ravan.ai',
      'Referer': 'https://www.ravan.ai/'
    },
    body: JSON.stringify(payload)
  });

  const text = await res.text();
  let parsed = {};
  try { parsed = JSON.parse(text); } catch {}
  if (!res.ok || !parsed?.data?.access_token || !parsed?.data?.url) {
    throw new Error(`Ravan web_call failed (HTTP ${res.status}): ${text.slice(0, 220)}`);
  }
  return {
    url: parsed.data.url,
    token: parsed.data.access_token,
    roomId: parsed.data.room_id || '',
    sessionId: parsed.data.session_id || ''
  };
}

/**
 * Bridges a Twilio <Connect><Stream> WebSocket directly into the exact Website Riya LiveKit Room.
 * Gives Twilio callers the exact same Iris voice, Agni Premium S2S listening, VAD, and barge-in.
 */
function attachTwilioLivekitBridge(ws, options) {
  const { config, aboutSummary, onCallStart, onCallUpdate, onCallEnd } = options;

  let closed = false;
  let streamSid = '';
  let callSid = '';
  let callerMeta = { from: '', to: '', direction: 'inbound' };
  let startedAt = Date.now();
  let sessionId = '';
  let roomId = '';
  let room = null;
  let audioSource = null;
  let activeOutputAbort = null;
  let subscribedTrackSids = new Set();
  let transcriptParts = [];
  let audioInReady = false;
  let earlyPcmChunks = [];
  let pcmInRemainder = new Int16Array(0);
  let mulawOutRemainder = Buffer.alloc(0);
  let captureQueue = Promise.resolve();
  let outboundFramesSent = 0;
  let inboundFramesSent = 0;

  function sendMulawToTwilio(mulawBuf) {
    if (closed || !streamSid || ws.readyState !== 1 || !mulawBuf.length) return;
    const combined = mulawOutRemainder.length ? Buffer.concat([mulawOutRemainder, mulawBuf]) : mulawBuf;
    let offset = 0;
    while (offset + TWILIO_CHUNK_BYTES <= combined.length) {
      const chunk = combined.subarray(offset, offset + TWILIO_CHUNK_BYTES);
      ws.send(JSON.stringify({
        event: 'media',
        streamSid,
        media: { payload: chunk.toString('base64') }
      }));
      outboundFramesSent++;
      offset += TWILIO_CHUNK_BYTES;
    }
    mulawOutRemainder = offset < combined.length ? Buffer.from(combined.subarray(offset)) : Buffer.alloc(0);
  }

  function queuePcm16ToLivekit(pcm16k) {
    if (closed || !pcm16k.length) return;
    if (!audioInReady || !audioSource) {
      // Buffer up to ~600ms while LiveKit connects so caller's first "Hello" isn't lost
      if (earlyPcmChunks.length < 30) earlyPcmChunks.push(pcm16k);
      return;
    }
    const { AudioFrame } = loadRtc();
    let merged;
    if (pcmInRemainder.length) {
      merged = new Int16Array(pcmInRemainder.length + pcm16k.length);
      merged.set(pcmInRemainder, 0);
      merged.set(pcm16k, pcmInRemainder.length);
    } else {
      merged = pcm16k;
    }

    let offset = 0;
    while (offset + LIVEKIT_FRAME_SAMPLES <= merged.length) {
      const slice = new Int16Array(merged.subarray(offset, offset + LIVEKIT_FRAME_SAMPLES));
      const frame = new AudioFrame(slice, INPUT_SAMPLE_RATE, 1, slice.length);
      captureQueue = captureQueue
        .then(() => {
          if (!closed && audioSource) return audioSource.captureFrame(frame);
        })
        .catch(() => {});
      inboundFramesSent++;
      offset += LIVEKIT_FRAME_SAMPLES;
    }
    pcmInRemainder = offset < merged.length ? new Int16Array(merged.subarray(offset)) : new Int16Array(0);
  }

  function pumpRemoteAudioTrack(track) {
    if (closed || !track) return;
    const trackSid = track.sid || `${Date.now()}_${Math.random()}`;
    if (subscribedTrackSids.has(trackSid)) return;
    subscribedTrackSids.add(trackSid);

    if (activeOutputAbort) activeOutputAbort.abort();
    activeOutputAbort = new AbortController();
    const signal = activeOutputAbort.signal;

    const { AudioStream } = loadRtc();
    console.log(`🔊 [Twilio-LiveKit Bridge] Streaming Website Riya audio -> Twilio (CallSid=${callSid})`);

    (async () => {
      let audioStream = null;
      try {
        audioStream = new AudioStream(track, OUTPUT_SAMPLE_RATE, 1);
        for await (const frame of audioStream) {
          if (closed || signal.aborted) break;
          let pcm = frame.data;
          if (!pcm || !pcm.length) continue;
          if (frame.sampleRate && frame.sampleRate !== OUTPUT_SAMPLE_RATE) {
            pcm = downsampleTo8k(pcm, frame.sampleRate);
          }
          // If multi-channel returned unexpectedly, pick channel 0
          if (frame.channels && frame.channels > 1) {
            const mono = new Int16Array(Math.floor(pcm.length / frame.channels));
            for (let i = 0; i < mono.length; i++) mono[i] = pcm[i * frame.channels];
            pcm = mono;
          }
          sendMulawToTwilio(pcm16ToMulaw(pcm));
        }
      } catch (err) {
        if (!closed && !signal.aborted) {
          console.warn(`⚠️ [Twilio-LiveKit Bridge] Remote audio stream ended: ${err.message}`);
        }
      } finally {
        try { if (audioStream && typeof audioStream.close === 'function') audioStream.close(); } catch {}
      }
    })();
  }

  async function connectToWebsiteRiya() {
    try {
      const rtc = loadRtc();
      const { Room, RoomEvent, AudioSource, LocalAudioTrack, TrackPublishOptions, TrackSource, TrackKind } = rtc;

      const roomInfo = await createWebsiteRiyaRoom(config, aboutSummary);
      if (closed) return;
      sessionId = roomInfo.sessionId;
      roomId = roomInfo.roomId;

      if (onCallUpdate) {
        onCallUpdate(callSid || streamSid, {
          sessionId,
          roomId,
          recordingUrl: sessionId ? `https://${config.apiHost}/api/v1/calling/sessions/${sessionId}/recording` : ''
        });
      }

      room = new Room();

      room.on(RoomEvent.TrackSubscribed, (track) => {
        if (track && track.kind === TrackKind.KIND_AUDIO) {
          pumpRemoteAudioTrack(track);
        }
      });

      room.on(RoomEvent.DataReceived, (payload) => {
        try {
          const text = Buffer.from(payload).toString('utf8');
          if (text && text.length < 500) {
            transcriptParts.push(text);
            if (transcriptParts.length > 20) transcriptParts = transcriptParts.slice(-20);
          }
        } catch {}
      });

      room.on(RoomEvent.Disconnected, () => {
        if (!closed) cleanup('agent_disconnected');
      });

      await room.connect(roomInfo.url, roomInfo.token, {
        autoSubscribe: true,
        dynacast: false
      });

      if (closed) {
        try { await room.disconnect(); } catch {}
        return;
      }

      // Publish phone caller's audio as microphone track inside Riya's LiveKit room
      audioSource = new AudioSource(INPUT_SAMPLE_RATE, 1);
      const localTrack = LocalAudioTrack.createAudioTrack('twilio-phone-caller', audioSource);
      const publishOpts = new TrackPublishOptions();
      publishOpts.source = TrackSource.SOURCE_MICROPHONE;
      await room.localParticipant.publishTrack(localTrack, publishOpts);

      audioInReady = true;
      // Flush any caller audio captured while connecting
      while (earlyPcmChunks.length && !closed) {
        queuePcm16ToLivekit(earlyPcmChunks.shift());
      }

      // Check if Riya's audio track was already published before TrackSubscribed fired
      for (const participant of room.remoteParticipants.values()) {
        for (const pub of participant.trackPublications.values()) {
          if (pub.track && pub.track.kind === TrackKind.KIND_AUDIO) {
            pumpRemoteAudioTrack(pub.track);
          }
        }
      }

      console.log(`✅ [Twilio-LiveKit Bridge] Connected CallSid=${callSid} <-> Riya Session=${sessionId} (Room=${roomId})`);
    } catch (err) {
      console.error(`❌ [Twilio-LiveKit Bridge Error] CallSid=${callSid}: ${err.message}`);
      cleanup('bridge_error', err.message);
    }
  }

  function cleanup(reason = 'completed', errorMessage = '') {
    if (closed) return;
    closed = true;
    audioInReady = false;
    earlyPcmChunks = [];

    if (activeOutputAbort) {
      activeOutputAbort.abort();
      activeOutputAbort = null;
    }

    const durationSec = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
    console.log(`📴 [Twilio-LiveKit Bridge Ended] CallSid=${callSid} | Dur=${durationSec}s | In=${inboundFramesSent} Out=${outboundFramesSent} | Reason=${reason}`);

    if (onCallEnd) {
      onCallEnd(callSid || streamSid, {
        status: errorMessage ? 'failed' : 'completed',
        durationSec,
        disconnectReason: reason,
        errorMessage,
        sessionId,
        roomId,
        recordingUrl: sessionId ? `https://${config.apiHost}/api/v1/calling/sessions/${sessionId}/recording` : '',
        transcriptPreview: transcriptParts.join(' | ').slice(0, 600)
      });
    }

    if (audioSource) {
      try { audioSource.close(); } catch {}
      audioSource = null;
    }
    if (room) {
      try { room.disconnect().catch(() => {}); } catch {}
      room = null;
    }
    try {
      if (ws.readyState === 1 || ws.readyState === 0) ws.close();
    } catch {}
  }

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    if (msg.event === 'start') {
      streamSid = msg.streamSid || msg.start?.streamSid || '';
      callSid = msg.start?.callSid || `stream_${Date.now()}`;
      startedAt = Date.now();
      const params = msg.start?.customParameters || {};
      callerMeta = {
        from: params.from || params.caller || '',
        to: params.to || '',
        direction: params.direction || 'inbound'
      };
      console.log(`🎙️ [Twilio Stream Start] CallSid=${callSid} | StreamSid=${streamSid} | From=${callerMeta.from} | To=${callerMeta.to} | Dir=${callerMeta.direction}`);

      if (onCallStart) {
        onCallStart({
          callId: callSid,
          fromNumber: callerMeta.from,
          toNumber: callerMeta.to,
          callerNumber: callerMeta.direction === 'inbound' ? callerMeta.from : callerMeta.to,
          direction: callerMeta.direction,
          provider: 'twilio-livekit-riya',
          status: 'in_progress',
          startedAt: new Date(startedAt)
        });
      }

      connectToWebsiteRiya();
      return;
    }

    if (msg.event === 'media' && msg.media?.payload) {
      const mulawBuf = Buffer.from(msg.media.payload, 'base64');
      const pcm8k = mulawToPcm16(mulawBuf);
      const pcm16k = upsample8kTo16k(pcm8k);
      queuePcm16ToLivekit(pcm16k);
      return;
    }

    if (msg.event === 'stop') {
      cleanup('twilio_stop');
    }
  });

  ws.on('close', () => cleanup('ws_closed'));
  ws.on('error', (err) => cleanup('ws_error', err.message));
}

module.exports = {
  attachTwilioLivekitBridge,
  createWebsiteRiyaRoom
};
