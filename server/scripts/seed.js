const { getEnv } = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const User = require('../models/User');
const Team = require('../models/Team');
const { ROLES, AUTH_PROVIDERS, TEAM_STATUS } = require('../utils/constants');

const seed = async () => {
  const seedPassword = process.env.SEED_PASSWORD;
  if (!seedPassword || seedPassword.length < 8) {
    console.error(
      'Please provide SEED_PASSWORD (minimum 8 characters) in environment variables before running seed.'
    );
    process.exit(1);
  }

  const env = getEnv();
  await connectDB(env.MONGODB_URI);

  try {
    let coordinator = await User.findOne({ email: 'coordinator@osny.gov' });
    if (!coordinator) {
      coordinator = await User.create({
        name: 'NYC Lead Coordinator',
        email: 'coordinator@osny.gov',
        password: seedPassword,
        role: ROLES.COORDINATOR,
        authProvider: AUTH_PROVIDERS.LOCAL,
        profile: {
          badgeNumber: 'COORD-001',
          department: 'NYC Emergency Command Center',
          phone: '212-555-0100',
        },
      });
      console.log('Created Coordinator:', coordinator.email);
    } else {
      console.log('Coordinator already exists:', coordinator.email);
    }

    let responder = await User.findOne({ email: 'responder.alpha@osny.gov' });
    if (!responder) {
      responder = await User.create({
        name: 'Unit Alpha Responder',
        email: 'responder.alpha@osny.gov',
        password: seedPassword,
        role: ROLES.RESPONDER,
        authProvider: AUTH_PROVIDERS.LOCAL,
        profile: {
          badgeNumber: 'RESP-101',
          department: 'FDNY Rescue Operations',
          phone: '212-555-0101',
        },
      });
      console.log('Created Responder:', responder.email);
    } else {
      console.log('Responder already exists:', responder.email);
    }

    let team = await Team.findOne({ name: 'Manhattan Rescue Unit 1' });
    if (!team) {
      team = await Team.create({
        name: 'Manhattan Rescue Unit 1',
        teamType: 'Rescue',
        members: [responder._id],
        status: TEAM_STATUS.AVAILABLE,
        contactInfo: {
          phone: '212-555-0199',
          radioChannel: 'TAC-1',
        },
        baseLocation: 'Midtown Manhattan Station 1',
      });
      responder.team = team._id;
      await responder.save();
      console.log('Created Team:', team.name);
    } else {
      console.log('Team already exists:', team.name);
    }

    console.log('Database seeding completed.');
  } finally {
    await disconnectDB();
  }
};

seed().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});

