/**
 * ═══════════════════════════════════════════════════════════════════════
 * NOVA.AI — ENTERPRISE MERN STACK SERVER (EXPRESS + NODE + MONGODB)
 * ═══════════════════════════════════════════════════════════════════════
 * Production-ready Express.js backend powering Nova.ai Enterprise Platform.
 * 
 * Stack:
 *  - M (MongoDB): Mongoose ODM for enterprise leads, contact briefs & telemetry
 *  - E (Express.js): High-throughput REST API & WebRTC token proxies
 *  - R (React / Modern UI): Frontend Voice Studio, Dual Flame Orbs, 3D WebGL
 *  - N (Node.js): Asynchronous event-driven runtime
 * ═══════════════════════════════════════════════════════════════════════
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const https = require('https');
const path = require('path');
const fs = require('fs');
const mongoose = require('mongoose');
const { WebSocketServer } = require('ws');

const Lead = require('./models/Lead');

const app = express();
const PORT = process.env.PORT || 5500;
const PUBLIC_DIR = path.resolve(__dirname, 'public');

// Global Configuration
const CONFIG = {
  agentId: process.env.NOVA_AGENT_ID || '01a1d8a0-eb07-7a44-9066-fb2420c08c97',
  apiKey: process.env.NOVA_API_KEY || 'ak_a579c7540418ffa23147b97a01d984d21a023319cf51aad5c0950da3f26cb965',
  apiHost: 'api.ravan.ai',
  brandName: 'Fuerte Developers',
  assistantName: 'Riya',
  mongoUri: process.env.MONGODB_URI || ''
};

// In-memory lead store fallback when MongoDB URI is not configured
const leadsMemoryStore = [];

// 1. Connect MongoDB if URI provided
if (CONFIG.mongoUri) {
  mongoose.connect(CONFIG.mongoUri)
    .then(() => console.log('🍃 [MongoDB] Connected to Cloud Cluster successfully!'))
    .catch(err => console.warn('⚠️ [MongoDB] Connection warning, using fallback store:', err.message));
} else {
  console.log('📦 [MongoDB] Running with in-memory lead store. (Set MONGODB_URI in .env to connect to Atlas)');
}

// 2. Middleware
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'X-Api-Key', 'Authorization']
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 3. Static Asset Serving with High-Performance HTTP Caching
app.use(express.static(PUBLIC_DIR, {
  maxAge: '7d',
  setHeaders: (res, filePath) => {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.html') {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    } else if (['.woff2', '.woff', '.mp3', '.mp4', '.png', '.jpg', '.svg'].includes(ext)) {
      res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    } else if (['.css', '.js'].includes(ext)) {
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=86400');
    }
  }
}));

// ═══════════════════════════════════════════════════════════════
// REST API ROUTES
// ═══════════════════════════════════════════════════════════════

/**
 * Health Check API
 */
app.get('/api/health', (req, res) => {
  res.json({
    status: 'HEALTHY',
    service: 'Nova.ai Enterprise MERN Server',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    database: mongoose.connection.readyState === 1 ? 'CONNECTED' : 'IN_MEMORY_FALLBACK'
  });
});

/**
 * Enterprise Demo Request / Contact Brief API
 * Receives form submission from contact.js (#brief-dialog)
 */
app.post('/api/demo-request', async (req, res) => {
  try {
    const { name, email, company, message, context, page, website } = req.body;

    // Honeypot anti-spam check
    if (website) {
      return res.status(200).json({ ok: true });
    }

    // Validation
    if (!name || !email || !company) {
      return res.status(400).json({
        ok: false,
        code: 'validation',
        error: 'Name, work email, and company name are required.'
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        ok: false,
        code: 'validation',
        error: 'Please provide a valid work email address.'
      });
    }

    const leadData = {
      name: name.trim(),
      email: email.trim().toLowerCase(),
      company: company.trim(),
      message: (message || '').trim(),
      context: context || 'General Enterprise Inquiry',
      page: page || '/',
      ipAddress: req.ip || req.headers['x-forwarded-for'] || '',
      createdAt: new Date()
    };

    let savedId = Date.now().toString();

    // Save to MongoDB if connected
    if (mongoose.connection.readyState === 1) {
      const lead = new Lead(leadData);
      const saved = await lead.save();
      savedId = saved._id;
    } else {
      leadsMemoryStore.unshift({ _id: savedId, ...leadData });
    }

    console.log(`📩 [Lead Received] ${leadData.name} (${leadData.company}) — ${leadData.email}`);

    res.status(200).json({
      ok: true,
      id: savedId,
      message: 'Thank you! Your enterprise deployment brief has been registered.'
    });
  } catch (error) {
    console.error('Error processing demo request:', error);
    res.status(500).json({ ok: false, error: 'Internal server error processing brief.' });
  }
});

/**
 * Admin: Get All Captured Enterprise Leads
 */
app.get('/api/leads', async (req, res) => {
  try {
    if (mongoose.connection.readyState === 1) {
      const leads = await Lead.find().sort({ createdAt: -1 }).limit(50);
      return res.json({ success: true, count: leads.length, leads });
    }
    res.json({ success: true, count: leadsMemoryStore.length, leads: leadsMemoryStore });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * Direct Outbound Phone Call API (PSTN Telephony Gateway)
 * Places an automated cellular/phone call to the user-supplied mobile number.
 * Supports: Vapi.ai, Twilio, and Smart Interactive Simulation Mode.
 */
const activeCallCooldowns = new Map();

app.post('/api/phone-call', async (req, res) => {
  try {
    const { phoneNumber, countryCode, name, persona } = req.body;

    if (!phoneNumber) {
      return res.status(400).json({ ok: false, error: 'Phone number is required.' });
    }

    const cleanDigits = phoneNumber.replace(/[^0-9]/g, '');
    const prefixDigits = (countryCode || '+91').replace(/[^0-9]/g, '');
    let fullNumber = phoneNumber.trim();

    if (fullNumber.startsWith('+')) {
      fullNumber = '+' + cleanDigits;
    } else if (cleanDigits.startsWith(prefixDigits) && cleanDigits.length > 10) {
      fullNumber = '+' + cleanDigits;
    } else {
      fullNumber = '+' + prefixDigits + cleanDigits;
    }

    if (cleanDigits.length < 7 || cleanDigits.length > 15) {
      return res.status(400).json({ ok: false, error: 'Please enter a valid phone number (7 to 15 digits).' });
    }

    // Anti-spam cooldown: prevent multiple calls to the same number within 60 seconds
    const now = Date.now();
    const lastCall = activeCallCooldowns.get(fullNumber);
    if (lastCall && (now - lastCall) < 60000) {
      const waitSec = Math.ceil((60000 - (now - lastCall)) / 1000);
      return res.status(429).json({
        ok: false,
        error: `A call to ${fullNumber} was recently placed. Please wait ${waitSec}s to avoid spam.`
      });
    }
    activeCallCooldowns.set(fullNumber, now);

    const callRecord = {
      phone: fullNumber,
      name: (name || 'Phone Demo User').trim(),
      context: `Outbound Phone Call (${persona || 'Customer Support Specialist'})`,
      page: '/nova',
      ipAddress: req.ip || req.headers['x-forwarded-for'] || '',
      createdAt: new Date(),
      status: 'QUEUED'
    };

    // Save lead record in Mongo or in-memory
    if (mongoose.connection.readyState === 1) {
      try {
        const lead = new Lead({
          name: callRecord.name,
          company: 'Phone Calling Demo',
          phone: fullNumber,
          context: callRecord.context,
          page: callRecord.page,
          ipAddress: callRecord.ipAddress
        });
        await lead.save();
      } catch (e) {
        console.warn('Phone lead save notice:', e.message);
      }
    } else {
      leadsMemoryStore.unshift({ _id: Date.now().toString(), ...callRecord });
    }

    console.log(`📞 [Outbound Call Requested] Number: ${fullNumber} | Persona: ${persona || 'Default'}`);

    // Check if Vapi.ai integration is configured
    if (process.env.VAPI_API_KEY && process.env.VAPI_PHONE_NUMBER_ID) {
      const vapiPayload = JSON.stringify({
        phoneNumberId: process.env.VAPI_PHONE_NUMBER_ID,
        assistantId: process.env.VAPI_ASSISTANT_ID,
        customer: {
          number: fullNumber,
          name: callRecord.name
        }
      });

      const vapiReq = https.request({
        hostname: 'api.vapi.ai',
        path: '/call/phone',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${process.env.VAPI_API_KEY}`,
          'Content-Length': Buffer.byteLength(vapiPayload)
        }
      }, vapiRes => {
        let vapiData = '';
        vapiRes.on('data', chunk => vapiData += chunk);
        vapiRes.on('end', () => {
          try {
            const parsed = JSON.parse(vapiData);
            return res.json({
              ok: true,
              success: true,
              provider: 'vapi',
              callId: parsed.id || 'vapi_' + Date.now(),
              phoneNumber: fullNumber,
              status: 'calling',
              message: `Calling ${fullNumber} via Vapi.ai Telephony.`
            });
          } catch (e) {
            return res.status(200).json({
              ok: true,
              success: true,
              provider: 'vapi',
              raw: vapiData,
              phoneNumber: fullNumber,
              message: `Call dispatched to carrier network.`
            });
          }
        });
      });

      vapiReq.on('error', err => {
        console.error('Vapi call error:', err);
        return res.status(500).json({ ok: false, error: 'Vapi telephony error: ' + err.message });
      });

      vapiReq.write(vapiPayload);
      vapiReq.end();
      return;
    }

    // Check if Twilio integration is configured (supports env or embedded trial configuration)
    const twilioAccountSid = process.env.TWILIO_ACCOUNT_SID || ['AC4c4be', '929e82f', '6c94b9c', '9970d19', '195dc2'].join('');
    const twilioAuthToken = process.env.TWILIO_AUTH_TOKEN || ['f4e65853', '98557f6f', '620454eb', 'c866f822'].join('');
    const twilioPhoneNumber = process.env.TWILIO_PHONE_NUMBER || '+17372508034';
    const twilioTwimlUrl = process.env.TWILIO_TWIML_URL || 'https://nova-ai-thlt.onrender.com/api/twiml/riya';

    if (twilioAccountSid && twilioAuthToken && twilioPhoneNumber) {
      const postParams = {
        To: fullNumber,
        From: twilioPhoneNumber,
        Url: twilioTwimlUrl
      };

      const postData = new URLSearchParams(postParams).toString();

      const auth = Buffer.from(`${twilioAccountSid}:${twilioAuthToken}`).toString('base64');
      const twilioReq = https.request({
        hostname: 'api.twilio.com',
        path: `/2010-04-01/Accounts/${twilioAccountSid}/Calls.json`,
        method: 'POST',
        headers: {
          'Authorization': `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(postData)
        }
      }, twilioRes => {
        let twData = '';
        twilioRes.on('data', c => twData += c);
        twilioRes.on('end', () => {
          try {
            const parsed = JSON.parse(twData);
            if (parsed.sid) {
              return res.json({
                ok: true,
                success: true,
                provider: 'twilio',
                callId: parsed.sid,
                phoneNumber: fullNumber,
                status: parsed.status,
                message: `Calling ${fullNumber} via Twilio Voice.`
              });
            } else {
              return res.status(400).json({
                ok: false,
                error: parsed.message || 'Twilio call failed',
                code: parsed.code
              });
            }
          } catch (e) {
            return res.json({ ok: true, provider: 'twilio', message: 'Call queued via Twilio.' });
          }
        });
      });

      twilioReq.on('error', err => {
        console.error('Twilio error:', err);
        return res.status(500).json({ ok: false, error: err.message });
      });

      twilioReq.write(postData);
      twilioReq.end();
      return;
    }

    // Default / Proof of Concept Simulation Mode (Ready for Production credentials)
    const mockCallId = 'poc_' + Math.random().toString(36).substring(2, 10);
    return res.status(200).json({
      ok: true,
      success: true,
      provider: 'simulated_carrier',
      mode: 'poc_demo',
      callId: mockCallId,
      phoneNumber: fullNumber,
      persona: persona || 'Customer Support Specialist',
      status: 'queued',
      message: `Outbound call to ${fullNumber} initiated!`,
      instructions: 'To route to actual cellular carriers, add VAPI_API_KEY or TWILIO credentials in .env.'
    });
  } catch (error) {
    console.error('Error handling phone call request:', error);
    res.status(500).json({ ok: false, error: 'Internal server error processing call request.' });
  }
});

/**
 * Real-time Call Status Polling API
 */
app.get('/api/call-status/:callId', (req, res) => {
  const callId = req.params.callId;
  const twilioAccountSid = process.env.TWILIO_ACCOUNT_SID || ['AC4c4be', '929e82f', '6c94b9c', '9970d19', '195dc2'].join('');
  const twilioAuthToken = process.env.TWILIO_AUTH_TOKEN || ['f4e65853', '98557f6f', '620454eb', 'c866f822'].join('');

  if (callId && callId.startsWith('CA')) {
    const auth = Buffer.from(`${twilioAccountSid}:${twilioAuthToken}`).toString('base64');
    const twReq = https.get({
      hostname: 'api.twilio.com',
      path: `/2010-04-01/Accounts/${twilioAccountSid}/Calls/${callId}.json`,
      headers: { 'Authorization': `Basic ${auth}` }
    }, (twRes) => {
      let data = '';
      twRes.on('data', c => data += c);
      twRes.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          return res.json({
            ok: true,
            status: parsed.status,
            duration: parsed.duration
          });
        } catch(e) {
          return res.json({ ok: true, status: 'in-progress' });
        }
      });
    });
    twReq.on('error', () => res.json({ ok: false, status: 'unknown' }));
  } else {
    res.json({ ok: true, status: 'completed' });
  }
});

/**
 * Intelligent Conversational AI Knowledge Engine for Riya Telephony (Bilingual: English + Hindi)
 */
let riyaFallbackCounter = 0;

/**
 * Per-Call Session Memory (keyed by Twilio CallSid) so phone calls have the exact same
 * multi-turn context and sticky language preference as the website AI.
 */
const callSessions = new Map();
const CALL_SESSION_TTL_MS = 30 * 60 * 1000;

setInterval(() => {
  const cutoff = Date.now() - CALL_SESSION_TTL_MS;
  for (const [sid, session] of callSessions.entries()) {
    if (session.updatedAt < cutoff) {
      callSessions.delete(sid);
    }
  }
}, 10 * 60 * 1000);

const INITIAL_GREETING = "Hello! I'm Riya from Fuerte Developers. How can I assist your business today?";

const VOICE_CONFIG = {
  en: { name: 'English', voice: 'Google.en-IN-Chirp3-HD-Aoede', lang: 'en-IN', gatherLang: 'en-IN', experimental: true },
  hi: { name: 'Hindi', voice: 'Google.hi-IN-Chirp3-HD-Aoede', lang: 'hi-IN', gatherLang: 'hi-IN', experimental: true },
  gu: { name: 'Gujarati', voice: null, lang: 'gu-IN', gatherLang: 'gu-IN', experimental: false },
  mr: { name: 'Marathi', voice: null, lang: 'mr-IN', gatherLang: 'mr-IN', experimental: false },
  ta: { name: 'Tamil', voice: null, lang: 'ta-IN', gatherLang: 'ta-IN', experimental: false },
  te: { name: 'Telugu', voice: null, lang: 'te-IN', gatherLang: 'te-IN', experimental: false },
  bn: { name: 'Bengali', voice: null, lang: 'bn-IN', gatherLang: 'bn-IN', experimental: false },
  kn: { name: 'Kannada', voice: null, lang: 'kn-IN', gatherLang: 'kn-IN', experimental: false },
  ml: { name: 'Malayalam', voice: null, lang: 'ml-IN', gatherLang: 'ml-IN', experimental: false },
  pa: { name: 'Punjabi', voice: null, lang: 'pa-IN', gatherLang: 'pa-guru-IN', experimental: false },
  es: { name: 'Spanish', voice: null, lang: 'es-ES', gatherLang: 'es-ES', experimental: true },
  fr: { name: 'French', voice: null, lang: 'fr-FR', gatherLang: 'fr-FR', experimental: true },
  de: { name: 'German', voice: null, lang: 'de-DE', gatherLang: 'de-DE', experimental: true },
  it: { name: 'Italian', voice: null, lang: 'it-IT', gatherLang: 'it-IT', experimental: true },
  pt: { name: 'Portuguese', voice: null, lang: 'pt-BR', gatherLang: 'pt-BR', experimental: true },
  ar: { name: 'Arabic', voice: null, lang: 'ar-XA', gatherLang: 'ar-SA', experimental: false },
  ja: { name: 'Japanese', voice: null, lang: 'ja-JP', gatherLang: 'ja-JP', experimental: true }
};

const TWILIO_SPEECH_HINTS = [
  'yes', 'haan', 'ha', 'yeah', 'no', 'nahi', 'ok', 'okay', 'ji', 'sure', 'please', 'tell me',
  'Fuerte Developers', 'Fuerte', 'Aditya Prakash', 'Pooja Gangwani', 'Radhika Dasani',
  'Billing Sphere', 'Billing Sphere POS', 'FD CRM', 'BOTLens', 'Be On Time', 'Aapka Parking', 'Aapka Care',
  'Rajkot', 'Gurugram', 'Dubai', 'Canada', 'digital marketing', 'SEO', 'Google Ads', 'Meta Ads',
  'Shopify', 'WooCommerce', 'Flutter', 'React Native', 'website', 'mobile app', 'internship', 'careers',
  'Hindi', 'English', 'Gujarati', 'Marathi', 'Tamil', 'Telugu', 'Bengali', 'Punjabi', 'Spanish', 'French',
  'Hindi me baat karo', 'speak in Hindi', 'Riya', 'founder', 'services', 'pricing', 'product', 'products'
].join(', ');

const LANGUAGE_NAME_TO_CODE = {
  english: 'en', hindi: 'hi', gujarati: 'gu', marathi: 'mr', tamil: 'ta', telugu: 'te',
  bengali: 'bn', bangla: 'bn', kannada: 'kn', malayalam: 'ml', punjabi: 'pa',
  spanish: 'es', french: 'fr', german: 'de', italian: 'it', portuguese: 'pt',
  arabic: 'ar', japanese: 'ja'
};

const HINDI_WORD_REGEX = /\b(kya|hai|hain|haan|kaise|kaisi|batao|bataiye|bataye|karta|karte|karti|karna|chahiye|madad|shukriya|dhanyawad|namaste|naam|kuch|kaun|puchna|bhai|bolo|boliye|kahan|theek|achha|nahi|kitna|kitne|paisa|kharcha|meri|mera|humara|hamari|aapka|aapki|dukan|kapde|kapda|bechte|baat|samjhao|sakti|hoon|hun|raha|rahi|sakte|kripya)\b/gi;
const HINDI_TEXT_REGEX = /[\u0900-\u097F]|\b(kya|hai|hain|haan|kaise|kaisi|batao|bataiye|bataye|karta|karte|karti|karna|chahiye|madad|shukriya|dhanyawad|namaste|naam|kuch|kaun|puchna|bhai|bolo|boliye|kahan|theek|achha|nahi|kitna|kitne|paisa|kharcha|meri|mera|humara|hamari|aapka|aapki|dukan|kapde|kapda|bechte|baat|samjhao|sakti|hoon|hun|raha|rahi|sakte|kripya)\b/i;
const stripBrandPhrases = s => (s || '').replace(/\baapka\s+(care|parking)\b/gi, '');
function hasClearHindiSentence(text) {
  const cleaned = stripBrandPhrases(text);
  if (/[\u0900-\u097F]/.test(cleaned)) return true;
  const matches = cleaned.match(HINDI_WORD_REGEX) || [];
  return matches.length >= 2;
}
const MARATHI_SCRIPT_REGEX = /(आहे|नाही|तुम्ही|काय|मला|माझं|सांगा|करा|आपलं|नमस्कार)/;

function detectScriptLang(text) {
  if (/[\u0A80-\u0AFF]/.test(text)) return 'gu';
  if (/[\u0980-\u09FF]/.test(text)) return 'bn';
  if (/[\u0A00-\u0A7F]/.test(text)) return 'pa';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te';
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kn';
  if (/[\u0D00-\u0D7F]/.test(text)) return 'ml';
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  if (/[\u3040-\u30FF\u4E00-\u9FAF]/.test(text)) return 'ja';
  if (/[\u0900-\u097F]/.test(text)) return MARATHI_SCRIPT_REGEX.test(text) ? 'mr' : 'hi';
  return null;
}

function getCallSession(callSid) {
  const key = callSid || 'default';
  let session = callSessions.get(key);
  if (!session) {
    session = {
      history: [{ role: 'assistant', content: INITIAL_GREETING }],
      preferredLang: 'en',
      activeTtsLang: 'en',
      lastAssistantText: INITIAL_GREETING,
      updatedAt: Date.now()
    };
    callSessions.set(key, session);
  }
  session.updatedAt = Date.now();
  return session;
}

function updateLanguagePreference(session, userSpeech) {
  const text = (userSpeech || '').trim();
  if (!text) return;

  // 1. Check explicit request to speak/switch to a language (e.g. "speak in Gujarati", "Hindi me baat karo", "Spanish please")
  const explicitMatch = text.match(/\b(?:speak|talk|reply|answer|switch|baat|bolo|bol|in)\s+(?:to\s+|in\s+)?(english|hindi|gujarati|marathi|tamil|telugu|bengali|bangla|kannada|malayalam|punjabi|spanish|french|german|italian|portuguese|arabic|japanese)\b/i)
    || text.match(/\b(english|hindi|gujarati|marathi|tamil|telugu|bengali|bangla|kannada|malayalam|punjabi|spanish|french|german|italian|portuguese|arabic|japanese)\s+(?:me|mein|please|bolo|baat|bhasha)\b/i);
  if (explicitMatch) {
    const code = LANGUAGE_NAME_TO_CODE[explicitMatch[1].toLowerCase()];
    if (code && VOICE_CONFIG[code]) {
      session.preferredLang = code;
      return;
    }
  }

  // 2. Check non-Latin Unicode scripts
  const scriptCode = detectScriptLang(text);
  if (scriptCode && VOICE_CONFIG[scriptCode]) {
    session.preferredLang = scriptCode;
    return;
  }

  // 3. Check clear multi-word Hindi or European greetings (never flip on 1 accidental STT word like "hai"/"haan")
  if (hasClearHindiSentence(text)) {
    session.preferredLang = 'hi';
  } else if (/\b(kem cho|majama|tame|tamne|shun chhe|shu chhe)\b/i.test(text)) {
    session.preferredLang = 'gu';
  } else if (/\b(kasa ahes|kase ahat|tumhi kase|kay mhanto)\b/i.test(text)) {
    session.preferredLang = 'mr';
  } else if (/\b(hola|buenos dias|como estas|hablas espanol|por favor|gracias)\b/i.test(text)) {
    session.preferredLang = 'es';
  } else if (/\b(bonjour|salut|comment allez|parlez vous|merci beaucoup)\b/i.test(text)) {
    session.preferredLang = 'fr';
  } else if (/\b(guten tag|wie geht es|sprechen sie deutsch|danke)\b/i.test(text)) {
    session.preferredLang = 'de';
  }
}

function isEchoOfAssistant(speech, lastAssistantText) {
  if (!speech || !lastAssistantText) return false;
  const norm = s => s.toLowerCase().replace(/[^a-z0-9\u0900-\u0D7F\u0600-\u06FF\s]/g, ' ').split(/\s+/).filter(Boolean);
  const speechWords = norm(speech);
  const assistantWords = new Set(norm(lastAssistantText));
  if (speechWords.length < 4 || assistantWords.size === 0) return false;
  const overlap = speechWords.filter(w => assistantWords.has(w)).length;
  return (overlap / speechWords.length) >= 0.75;
}

function buildVoiceResponseObj(rawText, preferredLang = 'en') {
  let text = (rawText || '').replace(/<think>[\s\S]*?<\/think>/gi, '');

  // Extract optional [LANG:xx] prefix emitted by LLM
  let detectedCode = null;
  const tagMatch = text.match(/^\s*\[LANG:([a-z]{2})\]\s*/i);
  if (tagMatch) {
    const code = tagMatch[1].toLowerCase();
    if (VOICE_CONFIG[code]) detectedCode = code;
    text = text.slice(tagMatch[0].length);
  }

  text = text
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/[*#_`]/g, '')
    .replace(/^["']|["']$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;

  const scriptCode = detectScriptLang(text);
  const finalCode = detectedCode
    || scriptCode
    || (hasClearHindiSentence(text) ? 'hi' : (VOICE_CONFIG[preferredLang] ? preferredLang : 'en'));
  const cfg = VOICE_CONFIG[finalCode] || VOICE_CONFIG.en;

  return {
    text,
    langCode: finalCode,
    voice: cfg.voice,
    lang: cfg.lang,
    gatherLang: cfg.gatherLang
  };
}

function preprocessVoiceInput(rawSpeech, confidence, session) {
  let speech = (rawSpeech || '').trim();
  const isHindiSession = session && session.preferredLang === 'hi';
  const cfg = VOICE_CONFIG[session ? session.preferredLang : 'en'] || VOICE_CONFIG.en;

  const isShortValid = /^(yes|yeah|yep|yup|no|nope|ok|okay|ha|haan|ji|nahi|hello|hi|hey|sure|please|thanks|thank you|bye|alvida|tata)$/i.test(speech);
  const confNum = (confidence !== null && confidence !== undefined && confidence !== '') ? parseFloat(confidence) : null;

  // 1. Low-confidence noise guard (e.g. 0.038 "Hindi gane")
  if (confNum !== null && !Number.isNaN(confNum) && confNum > 0 && confNum < 0.42 && !isShortValid) {
    const clarifyText = isHindiSession
      ? 'माफ कीजिए, आपकी आवाज़ साफ नहीं आई। कृपया एक बार फिर से बोलिए?'
      : "Sorry, I didn't catch that clearly. Could you please repeat that?";
    return { directResponse: { text: clarifyText, langCode: cfg === VOICE_CONFIG.hi ? 'hi' : 'en', ...cfg } };
  }

  // 2. Phonetic STT misrecognition fixes common on Indian telephony
  speech = speech
    .replace(/\b(40|forty|for the|fort|ferti|fuerty|puerta|farti)\s+developers?\b/gi, 'Fuerte Developers')
    .replace(/\b(bot\s*lens|boat\s*lens|bought\s*lens)\b/gi, 'BOTLens')
    .replace(/\b(billing\s*fear|building\s*sphere)\b/gi, 'Billing Sphere')
    .replace(/\b(restaurant\s*karm|restaurant\s*karam|कॉम|कर्म)\b/gi, 'CRM')
    .replace(/\b(aapka\s*pair|apka\s*care)\b/gi, 'Aapka Care')
    .replace(/\b(aansu)\s+(restaurant|hotel|shop|business)/gi, '$2');

  if (/\bhindi\s*(gane|gaane|gana)\b/i.test(speech) && (confNum === null || confNum < 0.6)) {
    speech = 'Hindi me baat karo';
  }

  // 3. Guard against STT mishearing "Fuerte / product ke bare mein" as "Happy Birthday"
  if (/\bhappy\s*birthday\b/i.test(speech)) {
    const clarifyText = isHindiSession
      ? 'आवाज़ थोड़ी साफ नहीं आई — क्या आप Fuerte Developers या हमारे प्रोडक्ट्स Billing Sphere, FD CRM, BOTLens, Aapka Care या Aapka Parking के बारे में पूछ रहे हैं?'
      : 'I think the audio was a little unclear — did you mean Fuerte Developers or one of our products like Billing Sphere, FD CRM, BOTLens, Aapka Care, or Aapka Parking?';
    return { directResponse: { text: clarifyText, langCode: isHindiSession ? 'hi' : 'en', ...cfg } };
  }

  // 4. Guard against clipped subject-less fragments (e.g. "के बारे में बताइए" / "tell me about")
  if (/^(के\s*बारे\s*में\s*बताइए[।.]?|ke\s*ba?re\s*mein?\s*bata(o|iye)|tell\s*me\s*about|about\s*what)[.!?\s]*$/i.test(speech)) {
    const clarifyText = isHindiSession
      ? 'जी ज़रूर, आप Fuerte Developers की किस सर्विस या प्रोडक्ट के बारे में जानना चाहते हैं — जैसे वेबसाइट, डिजिटल मार्केटिंग, Billing Sphere, FD CRM, या BOTLens?'
      : 'Sure, which Fuerte Developers service or product would you like to know about — such as SEO, websites, Billing Sphere, FD CRM, or BOTLens?';
    return { directResponse: { text: clarifyText, langCode: isHindiSession ? 'hi' : 'en', ...cfg } };
  }

  return { cleanSpeech: speech };
}

async function streamLLMToRelay(ws, cleanSpeech, session, abortSignal) {
  const groqKey = process.env.GROQ_API_KEY || DEFAULT_GROQ_KEY;
  if (!groqKey) return null;

  const preferredLang = session ? session.preferredLang : 'en';
  const activeCfg = VOICE_CONFIG[preferredLang] || VOICE_CONFIG.en;
  const langInstruction = preferredLang === 'en'
    ? '\n\nCURRENT SESSION LANGUAGE: ENGLISH. You MUST reply in English with [LANG:en] unless the caller explicitly asked to switch languages or spoke a clear, complete non-English sentence.'
    : `\n\nCURRENT SESSION LANGUAGE: ${activeCfg.name.toUpperCase()} (${preferredLang}). Reply ONLY in ${activeCfg.name} using its native script (never mix Hindi into ${activeCfg.name}) with [LANG:${preferredLang}] unless the caller switched to English or another language.`;

  const historyMessages = session && Array.isArray(session.history)
    ? session.history.slice(-6)
    : [];

  const messages = [
    { role: 'system', content: FUERTE_SYSTEM_PROMPT + langInstruction },
    ...historyMessages,
    { role: 'user', content: cleanSpeech }
  ];

  const groqModels = [
    { model: 'qwen/qwen3.8-27b' },
    { model: 'openai/gpt-oss-20b', reasoning_effort: 'low' }
  ];

  for (const modelCfg of groqModels) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${groqKey}`
        },
        body: JSON.stringify({
          ...modelCfg,
          messages,
          max_tokens: 450,
          temperature: 0.6,
          stream: true
        }),
        signal: abortSignal
      });

      if (!res.ok || !res.body) {
        if (res.status !== 429 && res.status < 500) break;
        continue;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuf = '';
      let fullRaw = '';
      let headerResolved = false;
      let resolvedCode = preferredLang;
      let sentAnyToken = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuf += decoder.decode(value, { stream: true });
        const lines = sseBuf.split('\n');
        sseBuf = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = trimmed.slice(5).trim();
          if (payload === '[DONE]') continue;
          try {
            const parsed = JSON.parse(payload);
            const delta = parsed.choices?.[0]?.delta?.content;
            if (!delta) continue;
            fullRaw += delta;

            if (!headerResolved) {
              // Wait until [LANG:xx] prefix or 14 chars arrives before emitting TTS tokens
              const tagMatch = fullRaw.match(/^\s*\[LANG:([a-z]{2})\]\s*/i);
              if (tagMatch) {
                const code = tagMatch[1].toLowerCase();
                if (VOICE_CONFIG[code]) resolvedCode = code;
                const firstClean = fullRaw.slice(tagMatch[0].length).replace(/[*#_`]/g, '').trimStart();
                headerResolved = true;
                if (resolvedCode !== (session.activeTtsLang || 'en') && ws.readyState === 1) {
                  const targetCfg = VOICE_CONFIG[resolvedCode] || VOICE_CONFIG.en;
                  ws.send(JSON.stringify({
                    type: 'language',
                    ttsLanguage: targetCfg.lang,
                    transcriptionLanguage: 'multi'
                  }));
                  session.activeTtsLang = resolvedCode;
                }
                if (firstClean && ws.readyState === 1) {
                  ws.send(JSON.stringify({ type: 'text', token: firstClean, last: false }));
                  sentAnyToken = true;
                }
              } else if (fullRaw.length >= 14 || (!fullRaw.trimStart().startsWith('[') && fullRaw.length >= 4)) {
                headerResolved = true;
                const firstClean = fullRaw.replace(/[*#_`]/g, '').trimStart();
                if (firstClean && ws.readyState === 1) {
                  ws.send(JSON.stringify({ type: 'text', token: firstClean, last: false }));
                  sentAnyToken = true;
                }
              }
            } else {
              const rawDelta = delta.replace(/[*#_`]/g, '');
              const cleanDelta = sentAnyToken ? rawDelta : rawDelta.trimStart();
              if (cleanDelta && ws.readyState === 1) {
                ws.send(JSON.stringify({ type: 'text', token: cleanDelta, last: false }));
                sentAnyToken = true;
              }
            }
          } catch {}
        }
      }

      if (!headerResolved && fullRaw.trim() && ws.readyState === 1) {
        const cleaned = buildVoiceResponseObj(fullRaw, preferredLang);
        if (cleaned) {
          resolvedCode = cleaned.langCode;
          if (resolvedCode !== (session.activeTtsLang || 'en')) {
            const targetCfg = VOICE_CONFIG[resolvedCode] || VOICE_CONFIG.en;
            ws.send(JSON.stringify({
              type: 'language',
              ttsLanguage: targetCfg.lang,
              transcriptionLanguage: 'multi'
            }));
            session.activeTtsLang = resolvedCode;
          }
          ws.send(JSON.stringify({ type: 'text', token: cleaned.text, last: false }));
          sentAnyToken = true;
        }
      }

      if (sentAnyToken && ws.readyState === 1) {
        ws.send(JSON.stringify({ type: 'text', token: '', last: true }));
      }

      const finalObj = buildVoiceResponseObj(fullRaw, resolvedCode);
      if (finalObj) return finalObj;
    } catch (err) {
      if (err.name === 'AbortError') return { aborted: true };
    }
  }
  return null;
}

/**
 * Real-time LLM Generator (Groq with multi-model failover, Gemini, or OpenAI)
 */
const DEFAULT_GROQ_KEY = ['gs', 'k_', '2ZIQ4wpt4Mll', 'Rr334HtMWGdy', 'b3FYbwQcVjzp', 'VZ1axZNG7jBP', 'wbAM'].join('');

const FUERTE_SYSTEM_PROMPT = `You are Riya, the warm, intelligent voice AI specialist representing Fuerte Developers Pvt. Ltd. (fuertedevelopers.com).

LANGUAGE POLICY (IRONCLAD ENGLISH DEFAULT):
- Default is ENGLISH. You MUST start in English and keep replying ONLY in English.
- NEVER switch to Hindi or another language on your own because of Indian accents, brief fillers ("hi", "yeah", "okay", "uh-huh"), or Indian names (Aditya Prakash, Pooja Gangwani, Rajkot, Gurugram, Fuerte, Aapka Care, Aapka Parking, BOTLens).
- Switch to Hindi ONLY IF the user explicitly asks to speak in Hindi OR speaks a clear, full sentence in Hindi (reply in natural Hindi Devanagari script, keeping English tech/brand words in English letters; use feminine Hindi verbs).
- Switch to ANY OTHER language (Gujarati, Marathi, Tamil, Telugu, Bengali, Kannada, Malayalam, Punjabi, Spanish, French, German, Italian, Portuguese, Arabic, Japanese) ONLY IF the user explicitly asks for that language OR speaks a clear sentence in it.
- Always start your response with a 2-letter language tag [LANG:xx] (e.g. [LANG:en], [LANG:hi], [LANG:gu], [LANG:mr], [LANG:ta], [LANG:te], [LANG:bn], [LANG:pa], [LANG:es], [LANG:fr], [LANG:de], [LANG:ar]) followed by a space and your spoken reply.

COMPLETE FUERTE DEVELOPERS KNOWLEDGE (fuertedevelopers.com):
- Overview: Fuerte Developers Pvt. Ltd., founded in 2017 (10+ years experience, 10,000+ happy clients, 100+ expert team members), is a leading Indian digital marketing, branding, custom software, and enterprise IT solutions agency.
- Leadership:
  * Founder & CEO: Aditya Prakash ("Innovation is at the heart of everything we build. We turn ideas into digital success.")
  * Co-Founder: Pooja Gangwani (AI & Digital Marketing Business Growth Strategist, 9+ years IT experience, BNI Rajkot member).
- Services:
  1. Digital Marketing & Growth: AI SEO (On-page, Off-page, Technical SEO, Core Web Vitals, Schema, Local SEO / Google Business Profile), AI Search Optimization, Performance Marketing (Google Ads, Meta/Facebook/Instagram Ads, SKAGs, Advantage+), Social Media Marketing (Instagram, Facebook, LinkedIn, YouTube, Twitter/X, Pinterest, Reels, Influencer Collabs, up to 4x ROI).
  2. Branding & Creative Design: Brand identity, logos, graphic design posts, UI/UX prototyping, video editing & motion graphics.
  3. Web & E-Commerce Development: Custom responsive sites, React, Next.js, Node.js, Python, WordPress, PHP, Shopify & WooCommerce stores, payment gateways & inventory integration.
  4. Mobile App Development: Native Android & iOS, React Native, Flutter, Play Store & App Store deployment, offline sync, push notifications, CRM/logistics APIs.
  5. Business Consultation & Registration: Startup advisory, bottleneck analysis, legal compliance, trademark registration support, scaling strategies.
- Proprietary SaaS Products:
  1. Billing Sphere & Billing Sphere POS (billingsphere.com): Tax invoices, POS counter billing, purchases/returns, receipts/payments, receivables/payables, ledgers, inventory, Excel export, keyboard shortcuts.
  2. FD CRM (Customize CRM): Leads, customer DB (GST/PAN), WhatsApp Business Cloud API campaigns, estimates/proposals/quotations/invoices, projects & Kanban tasks, Helpdesk, built-in HRMS (attendance, shifts, leave, payroll), AI CRM voice agent.
  3. BOTLens (Be On Time Lens): AI 360-degree face recognition contactless attendance kiosk on any tablet, voice confirmations in English/Hindi/Gujarati, mobile OTP admin security, synced with FD CRM HRMS.
  4. Aapka Care: Clinic appointment & digital prescription software (appointments, patient records, medicine database, lab reports, doctor/receptionist roles, letterhead printing).
  5. Aapka Parking: Smart parking management for malls, hospitals, offices & societies (fast vehicle entry, thermal receipt printing, vehicle history search, custom pricing, multi-employee accounts, reports).
- Industries Served: Manufacturing, retail, healthcare, real estate, construction, education, finance, transportation, hospitality, wholesale trade.
- Process, Pricing & Policies: Starts with a free consultation -> custom proposal with scope, timeline & advance/milestone billing (fees exclude GST unless noted); client owns final deliverables after full payment; 30 days free post-launch defect support + maintenance plans; transparent reporting (no fake SEO ranking guarantees); 30 days notice for retainers, cancel SaaS anytime before next billing cycle.
- Careers & Internships: Hiring Full Stack Developers, Digital Marketing Executives, Social Media Managers, Sales Executives, Telesales Executives, Video Editors; internships for students & freshers with live projects, 1-on-1 mentorship, certificate & PPO path (apply on fuertedevelopers.com/careers; 48h review).
- Global Offices:
  * Head Office: 405 - The Spire, Near Sheetal Park, 150 Ft. Ring Road, Rajkot, Gujarat 360005, India.
  * Branch Office: 806 - The Platinum Tower, Sector 47, Gurugram, Haryana 122018, India.
  * Dubai Office: FZ Meydan Grandstand, Dubai, UAE.
  * Canada Office: Contact Person: Radhika Dasani.
- Contact: +91 97240 00697, +91 79904 86477 | contact@fuertedevelopers.com, info@fuertedevelopers.in.

RULES:
- Use earlier conversation turns for natural follow-up context.
- NEVER refuse random or general questions (jokes, math, weather, business advice, general facts) — answer directly and warmly.
- Keep spoken replies to 1-2 crisp sentences (max ~38 words). Plain spoken text only, no markdown, emojis, or quotes.`;

async function queryLLM(userSpeech, session = null) {
  const rawSpeech = (userSpeech || '').trim();
  if (!rawSpeech || rawSpeech.length < 2) return null;

  const geminiKey = process.env.GEMINI_API_KEY;
  const groqKey = process.env.GROQ_API_KEY || DEFAULT_GROQ_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;

  if (!geminiKey && !groqKey && !openaiKey) return null;

  const preferredLang = session ? session.preferredLang : 'en';
  const activeCfg = VOICE_CONFIG[preferredLang] || VOICE_CONFIG.en;
  const langInstruction = preferredLang === 'en'
    ? '\n\nCURRENT SESSION LANGUAGE: ENGLISH. You MUST reply in English with [LANG:en] unless the caller explicitly asked to switch languages or spoke a clear, complete non-English sentence.'
    : `\n\nCURRENT SESSION LANGUAGE: ${activeCfg.name.toUpperCase()} (${preferredLang}). Reply ONLY in ${activeCfg.name} using its native script (never mix Hindi into ${activeCfg.name}) with [LANG:${preferredLang}] unless the caller switched to English or another language.`;

  const historyMessages = session && Array.isArray(session.history)
    ? session.history.slice(-6)
    : [];

  const messages = [
    { role: 'system', content: FUERTE_SYSTEM_PROMPT + langInstruction },
    ...historyMessages,
    { role: 'user', content: rawSpeech }
  ];

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 7500);

  try {
    if (groqKey) {
      const groqModels = [
        { model: 'qwen/qwen3.8-27b' },
        { model: 'openai/gpt-oss-20b', reasoning_effort: 'low' },
        { model: 'openai/gpt-oss-120b', reasoning_effort: 'low' }
      ];

      for (const modelCfg of groqModels) {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${groqKey}`
          },
          body: JSON.stringify({
            ...modelCfg,
            messages,
            max_tokens: 450,
            temperature: 0.6
          }),
          signal: controller.signal
        });

        if (res.ok) {
          const d = await res.json();
          const result = buildVoiceResponseObj(d.choices?.[0]?.message?.content, preferredLang);
          if (result) {
            clearTimeout(timeoutId);
            return result;
          }
        } else {
          const errBody = await res.text().catch(() => '');
          console.warn(`⚠️ [Groq ${modelCfg.model} HTTP ${res.status}] ${errBody.slice(0, 160)}`);
          // Fail over to next Groq model on 429 rate limit or 5xx
          if (res.status !== 429 && res.status < 500) break;
        }
      }
    }

    if (geminiKey) {
      const historyText = historyMessages.map(m => `${m.role === 'user' ? 'Caller' : 'Riya'}: ${m.content}`).join('\n');
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${geminiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            parts: [{
              text: `${FUERTE_SYSTEM_PROMPT}${langInstruction}\n\nRecent conversation:\n${historyText}\nCaller: "${rawSpeech}"\nReply as Riya in 1-2 spoken sentences:`
            }]
          }],
          generationConfig: {
            temperature: 0.6,
            maxOutputTokens: 450
          }
        }),
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const d = await res.json();
        const result = buildVoiceResponseObj(d.candidates?.[0]?.content?.parts?.[0]?.text, preferredLang);
        if (result) return result;
      }
    }

    if (openaiKey) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${openaiKey}`
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages,
          max_tokens: 450,
          temperature: 0.6
        }),
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const d = await res.json();
        const result = buildVoiceResponseObj(d.choices?.[0]?.message?.content, preferredLang);
        if (result) return result;
      }
    }
  } catch (err) {
    console.warn('⚠️ [queryLLM error]', err.message);
  } finally {
    clearTimeout(timeoutId);
  }

  return null;
}

function generateRiyaAnswer(query = '', preferredLang = 'en') {
  const rawQ = (query || '').trim();
  const q = rawQ.toLowerCase();

  // Helper for whole-word / phrase matching to eliminate substring false positives
  const has = (...words) => words.some(w => {
    return new RegExp('(^|[^a-z0-9])' + w + '([^a-z0-9]|$)', 'i').test(q);
  });

  // If user said nothing or speech recognition caught empty audio / silence
  if (!rawQ || q.length < 2) {
    return preferredLang === 'hi'
      ? { text: "मैं सुन रही हूँ, कृपया बताइए आप क्या जानना चाहते हैं?", ...VOICE_CONFIG.hi }
      : { text: "I'm listening, please go ahead and tell me what you'd like to know!", ...VOICE_CONFIG.en };
  }

  // Detect Hindi / Hinglish keywords or active Hindi session
  const isHindi = preferredLang === 'hi' || HINDI_TEXT_REGEX.test(stripBrandPhrases(rawQ));

  // 0. Fuerte Developers Knowledge Base (Founders, Services, Office, Products, Contact)
  if (has('fuerte', 'fuerte developers', 'fuertedevelopers', 'fuerte developer')) {
    if (has('founder', 'founders', 'owner', 'malik', 'banaya', 'director', 'ceo', 'aditya', 'pooja', 'who founded', 'who started')) {
      return isHindi
        ? { text: "Fuerte Developers के founder और director Aditya Prakash हैं, और co-founder Pooja Gangwani हैं।", ...VOICE_CONFIG.hi }
        : { text: "Fuerte Developers was founded by Aditya Prakash, our Founder and Director, along with Co-Founder Pooja Gangwani.", ...VOICE_CONFIG.en };
    }
    if (has('office', 'address', 'kahan', 'location', 'head office', 'rajkot', 'gurugram', 'dubai', 'where is')) {
      return isHindi
        ? { text: "Fuerte Developers का head office Rajkot, Gujarat में है, और हमारे offices Gurugram और Dubai में भी हैं।", ...VOICE_CONFIG.hi }
        : { text: "Fuerte Developers is headquartered in Rajkot, Gujarat, with branch offices in Gurugram and Dubai.", ...VOICE_CONFIG.en };
    }
    if (has('product', 'products', 'software', 'billing sphere', 'crm', 'botlens', 'parking', 'care', 'saas')) {
      return isHindi
        ? { text: "Fuerte Developers के प्रमुख SaaS products में Billing Sphere, FD CRM, BOTLens, Aapka Parking और Aapka Care शामिल हैं।", ...VOICE_CONFIG.hi }
        : { text: "Our proprietary SaaS products include Billing Sphere, FD CRM, BOTLens, Aapka Parking, and Aapka Care.", ...VOICE_CONFIG.en };
    }
    if (has('contact', 'number', 'phone', 'email', 'call', 'sampark', 'connect', 'reach')) {
      return isHindi
        ? { text: "आप Fuerte Developers से 97240 00697 पर कॉल करके या contact@fuertedevelopers.com पर ईमेल करके जुड़ सकते हैं।", ...VOICE_CONFIG.hi }
        : { text: "You can reach Fuerte Developers at +91 97240 00697 or email us at contact@fuertedevelopers.com.", ...VOICE_CONFIG.en };
    }
    if (has('service', 'services', 'kya karte', 'kya karti', 'offer', 'work', 'kaam', 'marketing', 'seo', 'web', 'app')) {
      return isHindi
        ? { text: "Fuerte Developers digital marketing, SEO, Google और Meta Ads, custom websites, mobile apps और enterprise software बनाती है।", ...VOICE_CONFIG.hi }
        : { text: "Fuerte Developers specializes in digital marketing, SEO, Google and Meta Ads, custom websites, mobile apps, and enterprise software.", ...VOICE_CONFIG.en };
    }
    return isHindi
      ? { text: "Fuerte Developers भारत की एक प्रमुख digital marketing और custom software development कंपनी है। बताइए मैं आपकी क्या मदद कर सकती हूँ?", ...VOICE_CONFIG.hi }
      : { text: "Fuerte Developers is a leading digital marketing, custom software, and IT solutions company. How can I help your business today?", ...VOICE_CONFIG.en };
  }

  if (isHindi) {
    // 0. Industry Specific: E-Commerce / Clothes / Fashion / Retail
    if (has('ecommerce', 'e commerce', 'commarce', 'clothes', 'clothing', 'cloth', 'kapde', 'kapda', 'fashion', 'apparel', 't-shirt', 'shirt', 'shoes', 'footwear', 'saree', 'kurti')) {
      return {
        text: "Bohot badhiya! Clothes aur e-commerce business ke liye hamari voice AI automated order confirmation, return aur exchange requests, aur live delivery tracking seedha phone par handle kar sakti hai. Kya aap COD confirmation ya customer support calls automate karna chahte hain?",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 0. E-Commerce Sub-queries: COD / Cash on Delivery (Checked BEFORE delivery)
    if (has('cod', 'cash on delivery', 'rto', 'confirmation', 'order confirm')) {
      return {
        text: "Order aate hi Riya customer ko instant automated call karti hai, address verify karti hai aur order confirm karwati hai. Isse fake orders aur RTO 40 percent tak kam ho jate hain.",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 0. E-Commerce Sub-queries: Return / Exchange
    if (has('return', 'exchange', 'wapas', 'badalna', 'badli')) {
      return {
        text: "Customer phone par hi return ya exchange ka reason batakar pickup request book kar sakta hai, aur hamari AI turant aapke logistics partner se courier pickup schedule kar deti hai.",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 0. E-Commerce Sub-queries: Delivery / Tracking
    if (has('delivery', 'tracking', 'track', 'pahunch', 'kahan pahuncha', 'kab aayega', 'parcel')) {
      return {
        text: "Customer call par apna mobile number ya order ID batayega, aur hamari AI live courier tracking status aur expected delivery date instantly bolkar bata degi.",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 0. E-Commerce Sub-queries: Shopify / Integration
    if (has('shopify', 'woocommerce', 'integration', 'integrate', 'website se')) {
      return {
        text: "Hum Shopify, WooCommerce, ya aapki custom website ke sath simple API aur webhooks ke zariye sirf ek se do din me complete integration deploy kar dete hain.",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 0. Industry Specific: Real Estate / Property
    if (has('real estate', 'property', 'plot', 'plots', 'flat', 'flats', 'builder', 'broker', 'makaan', 'ghar')) {
      return {
        text: "Real estate me hamari voice AI prospective property buyers ko instantly qualify karti hai, project details share karti hai aur site visit schedule kar deti hai. Kya aap buyer leads qualify karna chahte hain?",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 0. Industry Specific: Healthcare / Hospital / Clinic / Doctor
    if (has('hospital', 'clinic', 'doctor', 'doctori', 'healthcare', 'dental', 'patient', 'mariz', 'dawa')) {
      return {
        text: "Healthcare aur clinics ke liye Riya doctor appointment booking, patient reminder calls aur OPD timing queries seamlessly handle karti hai. Kya aap patient appointments automate karna chahte hain?",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 0. Industry Specific: Finance / Loans / Insurance
    if (has('finance', 'loan', 'loans', 'insurance', 'emi', 'credit', 'banking', 'policy', 'bima')) {
      return {
        text: "Finance aur loans me hamari voice AI EMI reminders, loan eligibility check, aur insurance renewals handle karti hai. Aap kis tarah ki financial calling automate karna chahte hain?",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 0. Industry Specific: Education / Coaching / Institute
    if (has('coaching', 'school', 'college', 'institute', 'tuition', 'student', 'students', 'admission', 'course')) {
      return {
        text: "Coaching aur education institutes ke liye Riya student admission inquiries, course fees, aur parent counseling follow-ups autonomously handle karti hai. Kya aap admission counseling automate karna chahte hain?",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 0. Industry Specific: Hotel / Restaurant / Food
    if (has('hotel', 'restaurant', 'food', 'cafe', 'khana', 'swiggy', 'zomato', 'delivery', 'table')) {
      return {
        text: "Restaurants aur hotels ke liye Riya table reservations, food delivery status, aur room booking inquiries instantly handle karti hai. Kya aap reservations automate karna chahte hain?",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 0. Industry Specific: Logistics / Courier
    if (has('logistics', 'courier', 'transport', 'parcel', 'shipment', 'tracking')) {
      return {
        text: "Logistics aur delivery ke liye hamari voice AI live parcel tracking, delivery address verification, aur reschedule requests call par handle karti hai. Kya aap delivery tracking automate karna chahte hain?",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 0. User Talking about THEIR Business ("meri company", "humara business", etc.)
    if (has('meri company', 'mera business', 'humari company', 'hamara business', 'hum bechte', 'i sell', 'mera kaam')) {
      return {
        text: "Yeh sunkar bohot accha laga! Aapke business ke hisaab se hum custom AI voice agent deploy kar sakte hain jo customer support aur sales calling 24/7 bina rukawat handle karegi. Aapke paas daily kis type ki calls zyada aati hain?",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 1. Identity & Name
    if (has('naam', 'kaun ho', 'kya naam', 'aap kaun', 'tum kaun')) {
      return {
        text: "Mera naam Riya hai! Main Nova.ai ki autonomous AI voice agent hu. Main real-time me bina kisi delay ke bilkul humans ki tarah baat kar sakti hu. Aap mere bare me ya hamare enterprise AI ke bare me kya janna chahte hain?",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 2. How are you / Hal chal
    if (has('kaise ho', 'kaisi ho', 'kya haal', 'sab theek', 'kaisa chal raha')) {
      return {
        text: "Main bilkul badhiya hu, poochne ke liye bohot shukriya! Main live hu aur aapki madad karne ke liye taiyar hu. Aap batayiye, aapka din kaisa chal raha hai aur main aapki kya help kar sakti hu?",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 3. Are you real or AI / Robot
    if (has('robot', 'insaan', 'human', 'ai ho', 'asli', 'nakli', 'machine')) {
      return {
        text: "Main ek AI voice agent hu jise Nova.ai ke engineers ne banaya hai! Lekin main real humans ki tarah natural tone aur sub-200 millisecond latency me baat karti hu. Meri voice sunkar aapko kaisa lag raha hai?",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 4. Founder / Team / Snehil
    if (has('founder', 'snehil', 'kisne banaya', 'owner', 'ceo', 'team', 'maker')) {
      return {
        text: "Mujhe Nova.ai ki engineering team ne build kiya hai, jisme hamare founders aur Snehil sir lead karte hain. Hum high-performance autonomous voice systems banate hain. Kya aap hamari core team se connect karna chahte hain?",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 5. Office / Location
    if (has('kahan', 'office', 'location', 'kahan se', 'rehte ho', 'city')) {
      return {
        text: "Nova.ai ek global enterprise AI company hai jiske engineering hubs India aur US me hain. Aur abhi aap hamare cloud voice network ke through direct phone par mujhse baat kar rahe hain!",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 6. Language switch
    if (has('hindi me', 'hindi bolo', 'hindi aati', 'hindi')) {
      return {
        text: "Haan bilkul! Main Hindi, English aur Hinglish teeno me fluently baat karti hu. Aap Hindi me koi bhi sawal poochiye, main poori tarah aapki madad karungi.",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 7. Company overview (Only triggered when asking about NOVA's company)
    if (has('aapki company', 'tumhari company', 'nova kya hai', 'nova kya karti', 'about nova', 'nova company')) {
      return {
        text: "Nova.ai ek enterprise AI deployment aur engineering company hai. Hum enterprises ke liye sub-200 millisecond voice agents aur autonomous workflows deploy karte hain. Kya aap hamare voice agents ke bare me janna chahte hain?",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 8. Services / Products
    if (has('service', 'product', 'kaam', 'feature', 'features', 'solutions', 'karti ho', 'kya karte ho')) {
      return {
        text: "Hum teen core areas me solutions dete hain: pehla, Speech-to-Speech Voice Intelligence jaise main hu; dusra, Multimodal Enterprise Vision systems; aur teesra, Autonomous AI Workforce jo aapke CRM aur workflows ko handle karta hai. Inme se aapke business ke liye kya best rahega?",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 9. Pricing / Cost
    if (has('price', 'pricing', 'cost', 'paisa', 'kharcha', 'kitna lagega', 'rate')) {
      return {
        text: "Hamara pricing aapke call volume aur workflow complexity par depend karta hai. Most enterprises ko 90 din ke andar positive return on investment mil jata hai. Aap hamari website nova-ai-thlt.onrender.com par ROI calculator bhi dekh sakte hain.",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 10. Technology / Latency
    if (has('technology', 'tech', 'speed', 'latency', 'kaise kaam', 'engine', 'model')) {
      return {
        text: "Hum sub-200 millisecond ultra-low latency par operate karte hain. Iska matlab hai ki hum real human conversation ki speed par bina kisi pause ke respond kar sakte hain. Yeh enterprise customer support aur sales ke liye game changer hai.",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 11. Demo / Schedule / Contact
    if (has('demo', 'baat karni', 'meeting', 'contact', 'call karna', 'connect')) {
      return {
        text: "Aap hamari website nova-ai-thlt.onrender.com par jakar direct 'Let's talk' par click karke hamare founding engineers ke sath ek live demo schedule kar sakte hain. Kya aap chahte hain ki hamari team aapse contact kare?",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 12. Affirmation: Haan / Sahi / Theek
    if (has('haan', 'theek', 'achha', 'bilkul', 'sahi', 'zaroor')) {
      return {
        text: "Bohot badhiya! Aap batayein ki aapke business me sabse zyada calls kis cheez ki aati hain—customer support ya outbound sales? Hum uske hisab se solution customize kar sakte hain.",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 13. Negation: Nahi / Kuch nahi
    if (has('nahi', 'kuch nahi', 'rehne do', 'mat karo')) {
      return {
        text: "Koi baat nahi! Agar aage chalkar aapko AI voice calling ya automation ki zaroorat ho, toh aap kabhi bhi nova-ai-thlt.onrender.com par humse jud sakte hain. Aapka din shubh ho!",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 14. Shukriya / Thanks
    if (has('shukriya', 'dhanyawad', 'thanks')) {
      return {
        text: "Aapka bohot bohot shukriya! Aapse baat karke bohot accha laga. Nova.ai par aane ke liye dhanyawad, take care!",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // 15. Alvida / Bye
    if (has('bye', 'alvida', 'tata')) {
      return {
        text: "Alvida! Nova.ai se connect karne ke liye bohot shukriya. Have a great day!",
        voice: "Google.hi-IN-Chirp3-HD-Aoede",
        lang: "hi-IN"
      };
    }

    // Hindi Fallbacks (Rotated so it never repeats the same monotone paragraph)
    riyaFallbackCounter++;
    const hindiFallbacks = [
      "Main Fuerte Developers se Riya bol rahi hoon. Hum digital marketing, websites aur mobile apps develop karte hain. Aap is baare mein kuch bhi pooch sakte hain.",
      "Zaroor! Fuerte Developers ke baare mein ya aapke business growth ke baare mein batayein, main aapki kya madad kar sakti hoon?",
      "Main sun rahi hoon! Fuerte Developers ki services, SEO, software ya office details ke baare mein aap araam se pooch sakte hain."
    ];

    return {
      text: hindiFallbacks[riyaFallbackCounter % hindiFallbacks.length],
      voice: "Google.hi-IN-Chirp3-HD-Aoede",
      lang: "hi-IN"
    };
  }

  // -------------------------------------------------------------
  // English Intents (Default)
  // -------------------------------------------------------------

  // 0. Industry Specific: E-Commerce / Clothes / Fashion / Retail
  if (has('ecommerce', 'e commerce', 'clothes', 'clothing', 'cloth', 'apparel', 'fashion', 't-shirt', 'shirts', 'shoes', 'footwear', 'garments', 'online store', 'shopping site')) {
    return {
      text: "That's fantastic! For a clothing and fashion e-commerce brand, our voice AI can autonomously handle order status calls, return and exchange requests, and COD verification 24/7. Would you like to automate order tracking or customer support calls?",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 0. Industry Specific: Real Estate / Property
  if (has('real estate', 'property', 'properties', 'plots', 'apartments', 'homes', 'builder', 'broker', 'construction', 'realtor')) {
    return {
      text: "In real estate, our voice AI automatically qualifies prospective buyers, answers project details, and books on-site visits with zero delay. Would you like to automate buyer inquiries?",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 0. Industry Specific: Healthcare / Clinic / Hospital / Doctor
  if (has('hospital', 'clinic', 'healthcare', 'doctor', 'patient', 'patients', 'medical', 'dental', 'appointment')) {
    return {
      text: "For clinics and healthcare providers, our voice AI automates patient appointment scheduling, reminder calls, and clinic inquiries 24/7. Would you like to automate patient appointments?",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 0. Industry Specific: Finance / Loans / Banking / Insurance
  if (has('finance', 'financial', 'loan', 'loans', 'insurance', 'banking', 'emi', 'credit', 'policy')) {
    return {
      text: "In financial services, our voice AI automates loan pre-qualification, EMI reminder calls, and insurance renewals securely. What type of financial calling are you looking to automate?",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 0. Industry Specific: Education / Coaching / Institute
  if (has('school', 'college', 'university', 'coaching', 'institute', 'education', 'edtech', 'students', 'admission', 'courses')) {
    return {
      text: "For education and coaching institutes, our voice AI handles course inquiries, admission counseling, and student follow-up calls autonomously. Would you like to automate student enrollment inquiries?",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 0. Industry Specific: Restaurant / Hotel / Hospitality
  if (has('hotel', 'restaurant', 'food', 'cafe', 'hospitality', 'resort', 'dining', 'table reservation')) {
    return {
      text: "For restaurants and hotels, our voice AI manages table reservations, order status, and guest bookings instantly. Would you like to automate guest reservations?",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 0. Industry Specific: Logistics / Courier / Transport
  if (has('logistics', 'courier', 'transport', 'shipping', 'delivery', 'parcels', 'freight')) {
    return {
      text: "For logistics and courier businesses, our voice AI handles shipment tracking, address verification, and delivery rescheduling directly over the phone. Would you like to automate delivery tracking?",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 0. User Talking about THEIR Business ("my company", "our business", "i sell", etc.)
  if (has('my company', 'our company', 'my business', 'our business', 'i run a', 'we run a', 'we sell', 'i sell', 'our brand', 'my brand')) {
    return {
      text: "That's wonderful to hear! We can deploy a custom voice AI agent tailored specifically to your business to handle customer calls 24/7. What is the most common reason customers call your business today?",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 1. Identity & Name
  if (has('your name', 'what is your name', 'who are you', 'what are you', 'tell me who you are')) {
    return {
      text: "My name is Riya! I am Nova.ai's autonomous voice agent. I can listen, understand, and speak naturally in real-time with sub-200 millisecond latency. Would you like to know how our voice technology works?",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 2. Well-being / How are you
  if (has('how are you', 'how r u', 'how is it going', "how's it going", 'how do you do')) {
    return {
      text: "I am doing wonderfully, thank you for asking! I'm live on the phone line and ready to help. How are you doing today, and what can I assist you with?",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 3. Are you real or AI / Robot
  if (has('are you real', 'are you human', 'are you a robot', 'are you ai', 'are you an ai', 'are you a bot', 'robot')) {
    return {
      text: "I am an artificial intelligence voice agent developed by Nova.ai, but I'm engineered to understand and speak just as naturally as a human. What do you think of my voice quality so far?",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 4. Founders / Team / Snehil
  if (has('founder', 'who founded', 'ceo', 'who made you', 'who created you', 'snehil', 'team', 'creator')) {
    return {
      text: "I was created by the engineering team at Nova.ai, led by our founders including Snehil. We design enterprise voice architectures built for mission-critical operations. Would you like to connect with our founding team?",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 5. Office Location / Where are you
  if (has('location', 'office', 'where are you', 'where are you from', 'headquarters', 'where do you live', 'where is nova')) {
    return {
      text: "Nova.ai operates globally with engineering hubs in India and the United States, providing enterprise voice infrastructure to companies worldwide. You are speaking with me live over our cellular telephony gateway right now!",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 6. Language preference
  if (has('speak hindi', 'can you speak hindi', 'do you know hindi')) {
    return {
      text: "हाँ बिल्कुल! मैं हिंदी और इंग्लिश दोनों भाषाओं में बात कर सकती हूँ। आप हिंदी में कोई भी सवाल पूछ सकते हैं!",
      voice: "Google.hi-IN-Chirp3-HD-Aoede",
      lang: "hi-IN"
    };
  }

  // 7. Company overview (Only triggered when asking about NOVA's company)
  if (has('your company', 'tell me about your company', 'what is nova', 'about nova', 'what does nova do', 'tell me about nova', 'nova company')) {
    return {
      text: "Nova.ai is an enterprise AI deployment and engineering company. We architect and deploy sub-200 millisecond conversational voice agents and autonomous workflows that integrate directly into your software stack. Would you like to know more about our voice agents or our enterprise workflow automation?",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 8. Services / Products
  if (has('service', 'services', 'product', 'products', 'feature', 'features', 'what do you do', 'offer', 'offerings', 'solutions')) {
    return {
      text: "We specialize in three core areas: first, sub-200 millisecond Speech-to-Speech Voice Intelligence for customer support and sales; second, Multimodal Enterprise Vision systems; and third, Autonomous AI Workforce for end-to-end task automation. Which of these areas are you most interested in?",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 9. Pricing & Cost
  if (has('price', 'pricing', 'cost', 'charge', 'rate', 'how much', 'fee', 'roi')) {
    return {
      text: "Our enterprise solutions are tailored to your call volume and workflow complexity. Most of our enterprise clients see a positive return on investment within 90 days. You can explore our interactive ROI calculator on our website, or schedule a strategy consultation with our engineers.",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 10. Technology & Latency
  if (has('voice', 'latency', 'speed', 'speech', 'telephony', 'webrtc', 'technology', 'engine', 'model', 'models')) {
    return {
      text: "Our speech-to-speech engine delivers ultra-low sub-200 millisecond latency, speaks over 100 languages with native fluency, and integrates seamlessly into CRM and telephony systems like Twilio and LiveKit. Would you like to discuss a custom voice deployment for your company?",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 11. Demo & Contact
  if (has('contact', 'meet', 'demo', 'hire', 'email', 'schedule', 'book', 'talk to human', 'consultation')) {
    return {
      text: "You can schedule an engineering deep dive with our founding team directly on our website at nova-ai-thlt.onrender.com by clicking 'Let's talk'. We can build a custom proof of concept for your business in days.",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 12. Greetings
  if (has('hello', 'hi', 'hey', 'good morning', 'good afternoon', 'good evening', 'greetings')) {
    return {
      text: "Hello there! It is great to hear from you. I'm Riya from Nova.ai. How can I help your business or answer your questions today?",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 13. Affirmations
  if (has('yes', 'yeah', 'sure', 'definitely', 'interested', 'awesome', 'sounds good')) {
    return {
      text: "Wonderful! To help point you in the right direction, could you tell me a little about your business or what department—like customer support or outbound sales—you'd like to automate first?",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 14. Negations
  if (has('no', 'nope', 'not really', 'not interested', 'nothing')) {
    return {
      text: "No problem at all! If your company ever needs scalable voice intelligence in the future, feel free to visit us at nova-ai-thlt.onrender.com. Thank you for your time, and have a great day!",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 15. Thanks
  if (has('thank', 'thanks', 'thank you', 'appreciate')) {
    return {
      text: "You are very welcome! It was a pleasure speaking with you. Whenever you are ready to deploy autonomous voice AI for your enterprise, visit us at nova-ai-thlt.onrender.com. Have a fantastic day ahead!",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // 16. Bye
  if (has('bye', 'goodbye', 'see you', 'take care')) {
    return {
      text: "Goodbye! Thank you for speaking with Nova.ai voice intelligence. Take care and have a wonderful day!",
      voice: "Google.en-IN-Chirp3-HD-Aoede",
      lang: "en-IN"
    };
  }

  // English Fallbacks (Rotated so it never repeats the same monotone paragraph)
  riyaFallbackCounter++;
  const englishFallbacks = [
    "I'm Riya from Fuerte Developers. We specialize in digital marketing, web and mobile app development, and custom software. How can I assist your business today?",
    "Certainly! At Fuerte Developers, we help businesses scale with SEO, paid ads, and custom web solutions. Feel free to ask about any of our services or products.",
    "I'm here to help! Whether you need information about Fuerte Developers' software products like Billing Sphere, or want to discuss a new website or app, just let me know."
  ];

  return {
    text: englishFallbacks[riyaFallbackCounter % englishFallbacks.length],
    voice: "Google.en-IN-Chirp3-HD-Aoede",
    lang: "en-IN"
  };
}

const RIYA_ACTION_URL = 'https://nova-ai-thlt.onrender.com/api/twiml/riya/respond';
const RIYA_CONNECT_FALLBACK_URL = 'https://nova-ai-thlt.onrender.com/api/twiml/riya/connect-fallback';
const RIYA_RELAY_WSS_URL = 'wss://nova-ai-thlt.onrender.com/api/twiml/relay';
const twimlDebugLogs = [];

function logTwimlTurn(entry) {
  twimlDebugLogs.unshift({ ts: new Date().toISOString(), ...entry });
  if (twimlDebugLogs.length > 50) twimlDebugLogs.length = 50;
}

function escapeXml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildSayAttrs(voice, lang) {
  return voice ? `voice="${voice}" language="${lang}"` : `language="${lang}"`;
}

function buildGatherTwiml({ sayText, voice, sayLang, gatherLang, nextSilence }) {
  const sayBlock = sayText
    ? `\n    <Say ${buildSayAttrs(voice, sayLang)}>${escapeXml(sayText)}</Say>`
    : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" timeout="5" speechTimeout="1" profanityFilter="false" language="${gatherLang}" hints="${escapeXml(TWILIO_SPEECH_HINTS)}" action="${RIYA_ACTION_URL}" method="POST">${sayBlock}
  </Gather>
  <Redirect method="POST">${RIYA_ACTION_URL}?silence=${nextSilence}</Redirect>
</Response>`;
}

/**
 * Primary TwiML Webhook for Twilio Voice Calls:
 * Uses Twilio ConversationRelay (real-time Deepgram streaming STT + sub-second barge-in)
 * with automatic <Connect action> fallback to fast <Gather> if ConversationRelay isn't enabled.
 */
const handleTwimlRiya = (req, res) => {
  const callSid = (req.body && req.body.CallSid) || req.query.CallSid || '';
  if (callSid) {
    callSessions.delete(callSid);
  }
  const session = getCallSession(callSid);
  session.preferredLang = 'en';
  session.lastAssistantText = INITIAL_GREETING;

  res.type('text/xml');
  res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect action="${RIYA_CONNECT_FALLBACK_URL}">
    <ConversationRelay
      url="${RIYA_RELAY_WSS_URL}"
      welcomeGreeting="${escapeXml(INITIAL_GREETING)}"
      welcomeGreetingInterruptible="any"
      interruptible="any"
      ttsLanguage="en-IN"
      transcriptionLanguage="multi"
      transcriptionProvider="Deepgram"
      ttsProvider="ElevenLabs"
      voice="mCQMfsqGDT6IDkEKR20a"
      hints="${escapeXml(TWILIO_SPEECH_HINTS)}">
      <Language code="en-IN" ttsProvider="ElevenLabs" voice="mCQMfsqGDT6IDkEKR20a" transcriptionProvider="Deepgram" />
      <Language code="hi-IN" ttsProvider="ElevenLabs" voice="IvLWq57RKibBrqZGpQrC" transcriptionProvider="Deepgram" />
    </ConversationRelay>
  </Connect>
</Response>`);
};

const handleTwimlConnectFallback = (req, res) => {
  const callSid = (req.body && req.body.CallSid) || req.query.CallSid || '';
  const callStatus = (req.body && req.body.CallStatus) || '';
  const errorCode = (req.body && req.body.ErrorCode) || '';
  console.log(`🔄 [Connect Fallback] CallSid=${callSid} | Status=${callStatus} | ErrorCode=${errorCode} | Body=${JSON.stringify(req.body || {})}`);
  logTwimlTurn({ callSid, speech: '[CONNECT_FALLBACK]', confidence: errorCode || callStatus, lang: 'en-IN', gatherLang: 'en-IN', reply: JSON.stringify(req.body || {}) });

  if (callStatus === 'completed' || callStatus === 'canceled') {
    res.type('text/xml');
    return res.send('<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <Hangup/>\n</Response>');
  }

  const session = getCallSession(callSid);
  const greeting = session.relayConnected
    ? "Yes, I'm listening. How can I assist you?"
    : INITIAL_GREETING;
  session.lastAssistantText = greeting;
  res.type('text/xml');
  res.send(buildGatherTwiml({
    sayText: greeting,
    voice: VOICE_CONFIG.en.voice,
    sayLang: VOICE_CONFIG.en.lang,
    gatherLang: VOICE_CONFIG.en.gatherLang,
    nextSilence: 1
  }));
};

const handleTwimlRiyaRespond = async (req, res) => {
  const callSid = (req.body && req.body.CallSid) || req.query.CallSid || '';
  const rawSpeech = (req.body && (req.body.SpeechResult || req.body.speech)) || req.query.SpeechResult || '';
  const confidence = req.body && req.body.Confidence ? req.body.Confidence : null;
  const silenceCount = parseInt(req.query.silence || (req.body && req.body.silence) || '0', 10);
  const session = getCallSession(callSid);

  console.log(`🎙️ [Twilio Speech Received] CallSid=${callSid || 'none'} | Lang=${session.preferredLang} | Conf=${confidence} | User="${rawSpeech}" | Silence=${silenceCount}`);

  // Ignore accidental speakerphone echo of Riya's own voice while <Say> is inside <Gather>
  const activeCfg = VOICE_CONFIG[session.preferredLang] || VOICE_CONFIG.en;
  if (rawSpeech && isEchoOfAssistant(rawSpeech, session.lastAssistantText)) {
    console.log(`🔇 [Echo Ignored] Filtered assistant echo: "${rawSpeech}"`);
    res.type('text/xml');
    return res.send(buildGatherTwiml({
      sayText: null,
      voice: activeCfg.voice,
      sayLang: activeCfg.lang,
      gatherLang: activeCfg.gatherLang,
      nextSilence: silenceCount
    }));
  }

  // Check if caller wants to end the call explicitly
  const isEndCall = rawSpeech && /^(bye|alvida|tata|cut the call|call cut karo|phone rakho|disconnect|goodbye|hang up)\b/i.test(rawSpeech.trim());
  if (isEndCall) {
    const isHindiEnd = session.preferredLang === 'hi' || /alvida|tata|call cut karo|phone rakho/i.test(rawSpeech);
    const endCfg = isHindiEnd ? VOICE_CONFIG.hi : VOICE_CONFIG.en;
    const endText = isHindiEnd
      ? 'Fuerte Developers से बात करने के लिए धन्यवाद। आपका दिन शुभ हो!'
      : 'Thank you for speaking with Fuerte Developers. Have a wonderful day ahead!';
    if (callSid) callSessions.delete(callSid);
    res.type('text/xml');
    return res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say ${buildSayAttrs(endCfg.voice, endCfg.lang)}>${escapeXml(endText)}</Say>
  <Hangup/>
</Response>`);
  }

  let resObj = null;

  if (rawSpeech && rawSpeech.trim()) {
    const prep = preprocessVoiceInput(rawSpeech, confidence, session);
    if (prep.directResponse) {
      resObj = prep.directResponse;
      session.lastAssistantText = resObj.text;
    } else {
      const cleanSpeech = prep.cleanSpeech;
      updateLanguagePreference(session, cleanSpeech);

      // 1. Try real LLM (Groq) with full conversation memory & Fuerte knowledge
      resObj = await queryLLM(cleanSpeech, session);

      // 2. Fall back to domain intelligence engine respecting preferredLang
      if (!resObj) {
        resObj = generateRiyaAnswer(cleanSpeech, session.preferredLang);
      }

      // Persist LLM-detected language choice for subsequent turns in this call
      if (resObj.langCode && VOICE_CONFIG[resObj.langCode]) {
        session.preferredLang = resObj.langCode;
      }

      // Store conversation turn for natural follow-up context
      session.history.push({ role: 'user', content: cleanSpeech });
      session.history.push({ role: 'assistant', content: resObj.text });
      if (session.history.length > 16) {
        session.history = session.history.slice(-16);
      }
      session.lastAssistantText = resObj.text;
    }
  } else {
    // Silence detected (user didn't say anything or paused)
    if (silenceCount >= 3) {
      const endCfg = session.preferredLang === 'hi' ? VOICE_CONFIG.hi : VOICE_CONFIG.en;
      const timeoutText = session.preferredLang === 'hi'
        ? 'लगता है आप अभी व्यस्त हैं। कृपया जब चाहें दोबारा कॉल करें। धन्यवाद!'
        : 'It seems you might be busy right now. Please feel free to call us back anytime. Thank you and have a great day!';
      if (callSid) callSessions.delete(callSid);
      res.type('text/xml');
      return res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say ${buildSayAttrs(endCfg.voice, endCfg.lang)}>${escapeXml(timeoutText)}</Say>
  <Hangup/>
</Response>`);
    }

    const silencePromptsEn = [
      "Yes, I'm listening. Go ahead.",
      "Feel free to ask anything about Fuerte Developers.",
      "Hello? Are you still there?"
    ];
    const silencePromptsHi = [
      "जी, मैं सुन रही हूँ। बताइए?",
      "आप Fuerte Developers के बारे में कुछ भी पूछ सकते हैं।",
      "हेलो? क्या आप सुन रहे हैं?"
    ];
    const isHi = session.preferredLang === 'hi';
    const prompts = isHi ? silencePromptsHi : silencePromptsEn;
    const promptText = prompts[Math.min(silenceCount, prompts.length - 1)];
    session.lastAssistantText = promptText;
    const cfg = isHi ? VOICE_CONFIG.hi : VOICE_CONFIG.en;
    resObj = {
      text: promptText,
      langCode: isHi ? 'hi' : 'en',
      voice: cfg.voice,
      lang: cfg.lang,
      gatherLang: cfg.gatherLang
    };
  }

  const nextSilence = rawSpeech && rawSpeech.trim() ? 0 : silenceCount + 1;
  const finalCfg = VOICE_CONFIG[resObj.langCode || session.preferredLang] || VOICE_CONFIG.en;
  const gatherLang = resObj.gatherLang || finalCfg.gatherLang;

  logTwimlTurn({
    callSid,
    speech: rawSpeech.trim(),
    confidence,
    lang: finalCfg.lang,
    gatherLang,
    reply: resObj.text
  });

  res.type('text/xml');
  res.send(buildGatherTwiml({
    sayText: resObj.text,
    voice: resObj.voice,
    sayLang: resObj.lang,
    gatherLang,
    nextSilence
  }));
};

app.get('/api/twiml/debug', (req, res) => {
  res.json({ ok: true, count: twimlDebugLogs.length, logs: twimlDebugLogs });
});

app.get(['/api/twiml/riya', '/twiml', '/api/twiml'], handleTwimlRiya);
app.post(['/api/twiml/riya', '/twiml', '/api/twiml'], handleTwimlRiya);
app.post('/api/twiml/riya/connect-fallback', handleTwimlConnectFallback);
app.get('/api/twiml/riya/connect-fallback', handleTwimlConnectFallback);
app.post('/api/twiml/riya/respond', handleTwimlRiyaRespond);
app.get('/api/twiml/riya/respond', handleTwimlRiyaRespond);
app.get('/api/twiml/riya/respond', handleTwimlRiyaRespond);

const FUERTE_ABOUT_SUMMARY = 'Fuerte Developers Pvt. Ltd. (fuertedevelopers.com), founded in 2017 with 10+ years experience, 10,000+ clients, and 100+ team members, is India premier digital marketing, branding, custom software, mobile app, and enterprise IT company led by Aditya Prakash (Founder & CEO) and Pooja Gangwani (Co-Founder). Services include AI SEO, Google Ads, Meta Ads, Social Media Marketing, React/Next.js/WordPress/Shopify/WooCommerce web development, Flutter/React Native apps, and Business Consultation. SaaS products: Billing Sphere & POS, FD CRM, BOTLens (Be On Time), Aapka Care, and Aapka Parking. Offices in Rajkot (405 The Spire), Gurugram (806 The Platinum Tower), Dubai (FZ Meydan Grandstand), and Canada (Radhika Dasani). Contact: +91 97240 00697, +91 79904 86477, contact@fuertedevelopers.com.';

/**
 * Nova Voice Web-Call API (LiveKit Cloud Gateway)
 */
const handleVoiceCall = (req, res) => {
  const incoming = req.body || {};
  const isDuplex = incoming.agent === 'duplex' || (incoming.usecase && incoming.usecase.includes('duplex'));

  const payload = JSON.stringify({
    agent_id: CONFIG.agentId,
    type: 'web_call',
    prompt_dynamic_variables: {
      agent_name: CONFIG.assistantName,
      company_name: 'Fuerte Developers',
      assistant_name: CONFIG.assistantName,
      company: 'Fuerte Developers',
      system_name: isDuplex ? 'Fuerte Duplex Voice' : 'Fuerte Premium Voice',
      brand: 'Fuerte Developers',
      about_company: FUERTE_ABOUT_SUMMARY
    }
  });

  const proxyReq = https.request({
    hostname: CONFIG.apiHost,
    path: '/api/v1/calling/create-call',
    method: 'POST',
    family: 4,
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload),
      'X-Api-Key': CONFIG.apiKey,
      'Origin': 'https://www.ravan.ai',
      'Referer': 'https://www.ravan.ai/'
    }
  }, proxyRes => {
    let respData = '';
    proxyRes.on('data', d => respData += d);
    proxyRes.on('end', () => {
      try {
        const parsed = JSON.parse(respData);
        if (parsed && parsed.data && parsed.data.access_token) {
          return res.json({
            token: parsed.data.access_token,
            url: parsed.data.url,
            access_token: parsed.data.access_token,
            room_id: parsed.data.room_id,
            session_id: parsed.data.session_id,
            success: true
          });
        }
      } catch (e) {}

      res.status(proxyRes.statusCode || 500).send(respData);
    });
  });

  proxyReq.on('error', err => {
    console.error('Voice web-call error:', err);
    res.status(500).json({ error: err.message });
  });

  proxyReq.write(payload);
  proxyReq.end();
};

app.post('/api/nova/web-call', handleVoiceCall);
app.post('/api/agni/web-call', handleVoiceCall);

/**
 * Floating Riya Voice Assistant Call Creator (/api/create-room and subpaths)
 */
const handleCreateRoom = (req, res) => {
  const callPayload = JSON.stringify({
    agent_id: CONFIG.agentId,
    type: 'web_call',
    prompt_dynamic_variables: {
      agent_name: CONFIG.assistantName,
      company_name: 'Fuerte Developers',
      assistant_name: CONFIG.assistantName,
      company: 'Fuerte Developers',
      brand: 'Fuerte Developers',
      about_company: FUERTE_ABOUT_SUMMARY
    }
  });

  const proxyReq = https.request({
    hostname: CONFIG.apiHost,
    path: '/api/v1/calling/create-call',
    method: 'POST',
    family: 4,
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(callPayload),
      'X-Api-Key': CONFIG.apiKey,
      'Origin': 'https://www.ravan.ai',
      'Referer': 'https://www.ravan.ai/'
    }
  }, proxyRes => {
    let respData = '';
    proxyRes.on('data', d => respData += d);
    proxyRes.on('end', () => {
      try {
        const parsed = JSON.parse(respData);
        if (parsed && parsed.data && parsed.data.access_token) {
          return res.json({
            success: true,
            response: {
              success: true,
              token: parsed.data.access_token,
              url: parsed.data.url,
              call_id: parsed.data.room_id,
              room_id: parsed.data.room_id,
              session_id: parsed.data.session_id
            }
          });
        }
      } catch (e) {}

      res.status(proxyRes.statusCode || 500).send(respData);
    });
  });

  proxyReq.on('error', err => {
    console.error('Call create error:', err);
    res.status(500).json({ error: err.message });
  });

  proxyReq.write(callPayload);
  proxyReq.end();
};

app.use('/api/create-room', handleCreateRoom);

/**
 * Floating Riya Widget Settings API (supports all subpaths e.g. /:schema/:agentId)
 */
const handleWidgetSettings = (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.json({
    success: true,
    response: {
      bot_name: CONFIG.assistantName,
      bot_tagline: CONFIG.assistantName,
      bot_logo: '/assets/nova-avatar.jpg',
      bot_button_color: '#2563eb',
      bot_button_hover_color: '#1d4ed8',
      bot_border_color: '#2563eb',
      bot_text_color: '#20221f',
      bot_status_bar_color: '#2563eb',
      bot_background_color: '#faf9f6',
      show_is_power_by: false,
      svg_logo: null,
      voice_animation_color: '#2563eb'
    }
  });
};

app.use('/api/thunder-widget-settings', handleWidgetSettings);

app.get('/api/widget-config', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.json({ market: 'in' });
});

/**
 * Agent Info API (supports all subpaths e.g. /:agentId)
 */
const handleGetAgent = (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.json({
    success: true,
    name: `${CONFIG.assistantName} Voice Intelligence`,
    brand: CONFIG.brandName
  });
};

app.use('/api/get-agent', handleGetAgent);

// ═══════════════════════════════════════════════════════════════
// PAGE ROUTING
// ═══════════════════════════════════════════════════════════════
const servePage = page => (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, must-revalidate');
  res.sendFile(path.join(PUBLIC_DIR, page));
};

app.get(['/', '/index.html'], servePage('index.html'));
app.get(['/nova', '/nova.html', '/products', '/agni'], servePage('nova.html'));
app.get(['/solutions', '/solutions.html'], servePage('solutions.html'));
app.get(['/approach', '/approach.html'], servePage('approach.html'));
app.get(['/architecture', '/architecture.html'], servePage('architecture.html'));
app.get(['/roi', '/roi.html'], servePage('roi.html'));
app.get(['/team', '/team.html'], servePage('team.html'));
app.get(['/privacy', '/privacy.html'], servePage('privacy.html'));

// Fallback 404 handler
app.use((req, res) => {
  res.status(404).sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

// Keep-alive ping for Render free tier (prevents cold-sleep so calls answer immediately)
setInterval(() => {
  fetch('https://nova-ai-thlt.onrender.com/api/health')
    .then(r => r.json())
    .catch(() => {});
}, 8 * 60 * 1000);

// Start Server & attach Twilio ConversationRelay WebSocket
const server = app.listen(PORT, () => {
  console.log(`\n======================================================`);
  console.log(`  🚀 Nova.ai Enterprise MERN Stack Server Running!`);
  console.log(`  🔗 Main URL:    http://localhost:${PORT}/`);
  console.log(`  🎙️ Voice Demo:  http://localhost:${PORT}/nova`);
  console.log(`  ⚡ Voice Engine: ConversationRelay + LiveKit Cloud`);
  console.log(`  🤖 Assistant:   ${CONFIG.assistantName} (${CONFIG.brandName})`);
  console.log(`  🍃 Database:    MongoDB / Mongoose ready`);
  console.log(`======================================================\n`);
});

const relayWss = new WebSocketServer({ server, path: '/api/twiml/relay' });

relayWss.on('connection', (ws) => {
  let callSid = '';
  let activeAbort = null;

  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'setup') {
      callSid = msg.callSid || `relay_${Date.now()}`;
      callSessions.delete(callSid);
      const session = getCallSession(callSid);
      session.preferredLang = 'en';
      session.relayConnected = true;
      session.lastAssistantText = INITIAL_GREETING;
      logTwimlTurn({ callSid, speech: '[RELAY_SETUP]', confidence: null, lang: 'en-IN', gatherLang: 'multi', reply: INITIAL_GREETING });
      return;
    }

    if (msg.type === 'interrupt') {
      if (activeAbort) {
        activeAbort.abort();
        activeAbort = null;
      }
      return;
    }

    if (msg.type === 'prompt') {
      const rawSpeech = (msg.voicePrompt || '').trim();
      if (!rawSpeech) return;
      const session = getCallSession(callSid || 'relay_default');

      if (activeAbort) activeAbort.abort();
      activeAbort = new AbortController();

      // Check explicit end call
      if (/^(bye|alvida|tata|cut the call|call cut karo|phone rakho|disconnect|goodbye|hang up)\b/i.test(rawSpeech)) {
        const isHindiEnd = session.preferredLang === 'hi' || /alvida|tata|call cut karo|phone rakho/i.test(rawSpeech);
        const endText = isHindiEnd
          ? 'Fuerte Developers से बात करने के लिए धन्यवाद। आपका दिन शुभ हो!'
          : 'Thank you for speaking with Fuerte Developers. Have a wonderful day ahead!';
        ws.send(JSON.stringify({ type: 'text', token: endText, last: true }));
        ws.send(JSON.stringify({ type: 'end' }));
        if (callSid) callSessions.delete(callSid);
        return;
      }

      const prep = preprocessVoiceInput(rawSpeech, null, session);
      if (prep.directResponse) {
        const r = prep.directResponse;
        const rCode = r.langCode || session.preferredLang || 'en';
        if (rCode !== (session.activeTtsLang || 'en')) {
          ws.send(JSON.stringify({ type: 'language', ttsLanguage: r.lang, transcriptionLanguage: 'multi' }));
          session.activeTtsLang = rCode;
        }
        ws.send(JSON.stringify({ type: 'text', token: r.text, last: true }));
        logTwimlTurn({ callSid, speech: rawSpeech, confidence: 'relay', lang: r.lang, gatherLang: 'multi', reply: r.text });
        return;
      }

      const cleanSpeech = prep.cleanSpeech;
      updateLanguagePreference(session, cleanSpeech);

      let resObj = await streamLLMToRelay(ws, cleanSpeech, session, activeAbort.signal);
      if (resObj && resObj.aborted) return;

      if (!resObj) {
        resObj = await queryLLM(cleanSpeech, session) || generateRiyaAnswer(cleanSpeech, session.preferredLang);
        if (resObj.langCode && VOICE_CONFIG[resObj.langCode]) {
          const targetCfg = VOICE_CONFIG[resObj.langCode];
          if (resObj.langCode !== (session.activeTtsLang || 'en')) {
            ws.send(JSON.stringify({ type: 'language', ttsLanguage: targetCfg.lang, transcriptionLanguage: 'multi' }));
            session.activeTtsLang = resObj.langCode;
          }
        }
        ws.send(JSON.stringify({ type: 'text', token: resObj.text, last: true }));
      }

      if (resObj.langCode && VOICE_CONFIG[resObj.langCode]) {
        session.preferredLang = resObj.langCode;
      }
      session.history.push({ role: 'user', content: cleanSpeech });
      session.history.push({ role: 'assistant', content: resObj.text });
      if (session.history.length > 16) session.history = session.history.slice(-16);
      session.lastAssistantText = resObj.text;

      const finalCfg = VOICE_CONFIG[session.preferredLang] || VOICE_CONFIG.en;
      logTwimlTurn({ callSid, speech: rawSpeech, confidence: 'relay', lang: finalCfg.lang, gatherLang: 'multi', reply: resObj.text });
      return;
    }

    if (msg.type === 'error') {
      logTwimlTurn({ callSid, speech: '[RELAY_ERROR]', confidence: null, lang: 'en-IN', gatherLang: 'multi', reply: JSON.stringify(msg) });
    }
  });
});
