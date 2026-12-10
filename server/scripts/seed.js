const { getEnv } = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const User = require('../models/User');
const Team = require('../models/Team');
const { ROLES, AUTH_PROVIDERS, TEAM_STATUS } = require('../utils/constants');

const seed = async () => {
  const env = getEnv();
  const seedPassword = process.env.SEED_PASSWORD;
  if (!seedPassword || seedPassword.length < 8) {
    console.error(
      'Please provide SEED_PASSWORD (minimum 8 characters) in server/.env or environment variables before running seed.'
    );
    process.exit(1);
  }

  await connectDB(env.MONGODB_URI, { dbName: env.MONGODB_DB_NAME });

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

    let responderAlpha = await User.findOne({ email: 'responder.alpha@osny.gov' });
    if (!responderAlpha) {
      responderAlpha = await User.create({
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
      console.log('Created Responder:', responderAlpha.email);
    } else {
      console.log('Responder already exists:', responderAlpha.email);
    }

    let responderBravo = await User.findOne({ email: 'responder.bravo@osny.gov' });
    if (!responderBravo) {
      responderBravo = await User.create({
        name: 'Unit Bravo Responder',
        email: 'responder.bravo@osny.gov',
        password: seedPassword,
        role: ROLES.RESPONDER,
        authProvider: AUTH_PROVIDERS.LOCAL,
        profile: {
          badgeNumber: 'RESP-202',
          department: 'FDNY Engine 7',
          phone: '718-555-0102',
        },
      });
      console.log('Created Responder:', responderBravo.email);
    } else {
      console.log('Responder already exists:', responderBravo.email);
    }

    let reporter = await User.findOne({ email: 'reporter@osny.gov' });
    if (!reporter) {
      reporter = await User.create({
        name: 'NYC Citizen Reporter',
        email: 'reporter@osny.gov',
        password: seedPassword,
        role: ROLES.REPORTER,
        authProvider: AUTH_PROVIDERS.LOCAL,
        profile: {
          phone: '212-555-0150',
          address: 'Manhattan, New York, NY',
        },
      });
      console.log('Created Reporter:', reporter.email);
    } else {
      console.log('Reporter already exists:', reporter.email);
    }

    let teamAlpha = await Team.findOne({ name: 'Manhattan Rescue Unit 1' });
    if (!teamAlpha) {
      teamAlpha = await Team.create({
        name: 'Manhattan Rescue Unit 1',
        teamType: 'Rescue',
        members: [responderAlpha._id],
        status: TEAM_STATUS.AVAILABLE,
        contactInfo: {
          phone: '212-555-0199',
          radioChannel: 'TAC-1',
        },
        baseLocation: 'Midtown Manhattan Station 1',
      });
      responderAlpha.team = teamAlpha._id;
      await responderAlpha.save();
      console.log('Created Team:', teamAlpha.name);
    } else {
      console.log('Team already exists:', teamAlpha.name);
    }

    let teamBravo = await Team.findOne({ name: 'Brooklyn Fire Engine 7' });
    if (!teamBravo) {
      teamBravo = await Team.create({
        name: 'Brooklyn Fire Engine 7',
        teamType: 'Fire',
        members: [responderBravo._id],
        status: TEAM_STATUS.AVAILABLE,
        contactInfo: {
          phone: '718-555-0198',
          radioChannel: 'TAC-2',
        },
        baseLocation: 'Downtown Brooklyn Station 7',
      });
      responderBravo.team = teamBravo._id;
      await responderBravo.save();
      console.log('Created Team:', teamBravo.name);
    } else {
      console.log('Team already exists:', teamBravo.name);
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

