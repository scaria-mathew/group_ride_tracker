import mongoose from 'mongoose';

const rideSchema = new mongoose.Schema({
  groupId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Group',
    required: true
  },
  startedAt: {
    type: Date,
    default: Date.now
  },
  endedAt: {
    type: Date,
    default: null
  },
  status: {
    type: String,
    enum: ['active', 'ended'],
    default: 'active'
  },
  destination: {
    type: {
      name: { type: String, trim: true },
      lat: { type: Number },
      lng: { type: Number }
    },
    default: null
  }
});

export const Ride = mongoose.model('Ride', rideSchema);
