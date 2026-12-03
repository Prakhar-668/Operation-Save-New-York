const http = require('http');
const https = require('https');
const AppError = require('../utils/AppError');

const SEVERITY_NUM_TO_LABEL = Object.freeze({
  1: 'Low',
  2: 'Medium',
  3: 'High',
  4: 'Critical',
});

const SEVERITY_LABEL_TO_NUM = Object.freeze({
  Low: 1,
  Medium: 2,
  High: 3,
  Critical: 4,
});

const requestAiService = (
  env,
  path,
  { method = 'GET', body, timeoutMs = 25000 } = {}
) =>
  new Promise((resolve, reject) => {
    const baseUrl = env?.AI_SERVICE_URL || 'http://127.0.0.1:8001';
    let targetUrl;
    try {
      targetUrl = new URL(path, `${baseUrl}/`);
    } catch {
      return reject(new AppError('Invalid AI_SERVICE_URL configuration', 500));
    }

    const isHttps = targetUrl.protocol === 'https:';
    const transport = isHttps ? https : http;
    const payload = body !== undefined ? JSON.stringify(body) : null;

    const headers = {
      Accept: 'application/json',
    };
    if (payload !== null) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (env?.AI_SERVICE_SECRET) {
      headers['X-AI-Service-Secret'] = env.AI_SERVICE_SECRET;
    }

    const req = transport.request(
      {
        protocol: targetUrl.protocol,
        hostname: targetUrl.hostname,
        port: targetUrl.port || (isHttps ? 443 : 80),
        path: `${targetUrl.pathname}${targetUrl.search}`,
        method,
        headers,
        timeout: timeoutMs,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed = null;
          try {
            parsed = raw ? JSON.parse(raw) : null;
          } catch {
            parsed = null;
          }

          if (res.statusCode >= 200 && res.statusCode < 300 && parsed) {
            return resolve(parsed);
          }

          const message =
            parsed?.detail ||
            parsed?.message ||
            `AI service returned status ${res.statusCode}`;
          const status = res.statusCode >= 400 && res.statusCode < 500 ? 400 : 503;
          return reject(new AppError(message, status));
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      reject(new AppError('AI service request timed out. Please try again.', 504));
    });

    req.on('error', () => {
      reject(
        new AppError(
          'AI service is currently unreachable. Ensure the Python AI service is running.',
          503
        )
      );
    });

    if (payload !== null) {
      req.write(payload);
    }
    req.end();
  });

const checkAiHealth = async (env) => {
  try {
    const res = await requestAiService(env, '/health', { method: 'GET', timeoutMs: 2500 });
    return {
      online: Boolean(res?.success),
      groqConfigured: Boolean(res?.groqConfigured),
    };
  } catch {
    return {
      online: false,
      groqConfigured: false,
    };
  }
};

const chatWithAi = (payload, env) =>
  requestAiService(env, '/chat/', { method: 'POST', body: payload });

const triageIncidentWithAi = (payload, env) =>
  requestAiService(env, '/triage/', { method: 'POST', body: payload });

const scorePriorityWithAi = (payload, env) =>
  requestAiService(env, '/priority/', { method: 'POST', body: payload });

const detectDuplicateWithAi = (payload, env) =>
  requestAiService(env, '/duplicate/', { method: 'POST', body: payload });

const assessVisionSeverityWithAi = (payload, env) =>
  requestAiService(env, '/severity/', { method: 'POST', body: payload, timeoutMs: 35000 });

module.exports = {
  SEVERITY_NUM_TO_LABEL,
  SEVERITY_LABEL_TO_NUM,
  checkAiHealth,
  chatWithAi,
  triageIncidentWithAi,
  scorePriorityWithAi,
  detectDuplicateWithAi,
  assessVisionSeverityWithAi,
};
