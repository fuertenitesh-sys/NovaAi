const mongoose = require('mongoose');

const callLogSchema = new mongoose.Schema({
  callId: { type: String, required: true, index: true },
  sessionId: { type: String, default: '' },
  roomId: { type: String, default: '' },
  fromNumber: { type: String, default: '' },
  toNumber: { type: String, default: '' },
  callerNumber: { type: String, default: '' },
  direction: { type: String, enum: ['inbound', 'outbound', 'unknown'], default: 'unknown' },
  provider: { type: String, default: 'unknown' },
  status: { type: String, default: 'in_progress' },
  durationSec: { type: Number, default: 0 },
  disconnectReason: { type: String, default: '' },
  recordingUrl: { type: String, default: '' },
  transcriptPreview: { type: String, default: '' },
  errorMessage: { type: String, default: '' },
  startedAt: { type: Date, default: Date.now },
  endedAt: { type: Date, default: null }
});

module.exports = mongoose.model('CallLog', callLogSchema);
