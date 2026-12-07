// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Cấu hình RabbitMQ của workspace (PID-00044 S06): relay outbox và consumer sự kiện dùng chung một URL, đọc từ biến môi
// trường và kiểm khi khởi động. Không in URL ra log (có mật khẩu).

/** Biến môi trường của URL RabbitMQ (tên trong infra/local/.env.example). */
export const MESSAGING_ENV = 'RABBITMQ_URL';

export interface MessagingConfig {
  readonly amqpUrl: string;
}

/** Lỗi cấu hình: nêu tên biến, không nêu giá trị. */
export class MessagingConfigError extends Error {
  override readonly name = 'MessagingConfigError';
}

/** Đọc và kiểm cấu hình; thiếu biến hay URL không phải amqp://, amqps:// thì ném MessagingConfigError. */
export function loadMessagingConfig(env: NodeJS.ProcessEnv = process.env): MessagingConfig {
  const value = env[MESSAGING_ENV]?.trim();
  if (!value) throw new MessagingConfigError(`workspace: thiếu biến môi trường ${MESSAGING_ENV}`);
  if (!URL.canParse(value)) throw new MessagingConfigError(`workspace: ${MESSAGING_ENV} không phải URL hợp lệ`);
  if (!['amqp:', 'amqps:'].includes(new URL(value).protocol)) {
    throw new MessagingConfigError(`workspace: ${MESSAGING_ENV} phải bắt đầu bằng amqp:// hoặc amqps://`);
  }
  return { amqpUrl: value };
}
