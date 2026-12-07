// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

/** Nguồn thời gian của service: test thay bằng đồng hồ giả (PID-00044 H4); lệnh ghi và truy vấn không dùng now() của database. */
export type Clock = () => Date;

/** Token DI của {@link Clock}. */
export const CLOCK = Symbol('workspace.clock');
