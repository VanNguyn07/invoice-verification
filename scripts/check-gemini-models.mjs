import { config } from '../server/src/config/env.js';
import { verifyGeminiModel } from '../server/src/services/gemini-extraction.service.js';
const models = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ['gemini-4-hydrogen', 'gemini-3.8-flash'];
if (!config.gemini.apiKey) {
  console.log(JSON.stringify({ configured: false, models: [] }, null, 2));
  process.exitCode = 1;
} else {
  const results = [];
  for (const model of models) {
    try {
      const info = await verifyGeminiModel({ ...config.gemini, model });
      results.push({ ...info, available: true });
    } catch (error) {
      results.push({ name: model, available: false, code: error.code || 'AI_UNAVAILABLE' });
    }
  }
  console.log(JSON.stringify({ configured: true, models: results }, null, 2));
}
