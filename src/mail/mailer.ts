import { config } from '../config.js';

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  idempotencyKey: string;
};

export type Mailer = (message: EmailMessage) => Promise<void>;

// Simulated email provider: fails randomly with probability MAIL_FAILURE_RATE.
export const simulatedMailer: Mailer = async (message) => {
  if (Math.random() < config.MAIL_FAILURE_RATE) {
    throw new Error('Simulated SMTP failure');
  }
  console.log(`[mail] to=${message.to} subject="${message.subject}" key=${message.idempotencyKey}`);
};