// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

export interface AuditMessagingConfig {
  readonly amqpUrl: string;
  /** Tham số queue `audit.events`; cục bộ để trống, trên cụm do topology của môi trường đặt (PID-00057). */
  readonly queueArguments?: Record<string, unknown>;
}

export const AUDIT_MESSAGING_CONFIG = Symbol('audit.messaging.config');

/** Lỗi chỉ nêu tên biến, không nêu giá trị (URL có mật khẩu). */
export function readMessagingConfig(env: NodeJS.ProcessEnv = process.env): AuditMessagingConfig {
  const amqpUrl = env['RABBITMQ_URL']?.trim();
  if (!amqpUrl) throw new Error('audit: thiếu cấu hình RABBITMQ_URL');
  if (!URL.canParse(amqpUrl) || !['amqp:', 'amqps:'].includes(new URL(amqpUrl).protocol)) {
    throw new Error('audit: RABBITMQ_URL phải là URL amqp:// hoặc amqps://');
  }
  return Object.freeze({ amqpUrl, queueArguments: readQueueArguments(env['RABBITMQ_QUEUE_ARGUMENTS']?.trim()) });
}

function readQueueArguments(value: string | undefined): Record<string, unknown> | undefined {
  if (!value) return undefined;
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { parsed = undefined; }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('audit: RABBITMQ_QUEUE_ARGUMENTS phải là một object JSON');
  }
  return parsed as Record<string, unknown>;
}
