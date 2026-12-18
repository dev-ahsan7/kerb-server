import express from 'express';
import { askGemini } from '../lib/assistant.js';
import { isText } from '../lib/helpers.js';

const router = express.Router();

// Everybody can ask, so one visitor can only send 20 messages in 10 minutes
const LIMIT = 20;
const LIMIT_TIME = 10 * 60 * 1000;
const visitors = new Map();

setInterval(() => visitors.clear(), LIMIT_TIME).unref();

const isOverLimit = (ip) => {
  const count = (visitors.get(ip) ?? 0) + 1;
  visitors.set(ip, count);
  return count > LIMIT;
};

// The whole chat comes from the browser, nothing is saved here
router.post('/', async (req, res) => {
  const messages = req.body?.messages;

  const isChat =
    Array.isArray(messages) &&
    messages.length > 0 &&
    messages.every(
      (message) => ['user', 'assistant'].includes(message?.role) && isText(message.text, 10000),
    );
  if (!isChat || messages.at(-1).role !== 'user') {
    return res.status(400).send({ message: 'Please write a question first' });
  }
  if (!isText(messages.at(-1).text, 500)) {
    return res.status(400).send({ message: 'Please keep your question under 500 characters' });
  }
  if (isOverLimit(req.ip)) {
    return res
      .status(429)
      .send({ message: 'That was a lot of questions. Please try again in 10 minutes.' });
  }

  // The last messages are enough to follow the chat, the first one has to be a question
  const recent = messages.slice(-11);
  const start = recent.findIndex((message) => message.role === 'user');

  const answer = await askGemini(recent.slice(start));
  if (!answer) {
    return res
      .status(502)
      .send({ message: 'The assistant can not answer right now. Please try again in a moment.' });
  }
  res.send({ answer });
});

export default router;
