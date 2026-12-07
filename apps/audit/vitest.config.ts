// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { defineConfig } from 'vitest/config';

// Test của audit chạm PostgreSQL thật qua Testcontainers (migration, quyền, trigger, pg_dump qua docker exec).
// Mặc định của vitest (test 5 s, hook 10 s) quá sát: trên máy hay runner CI có tải, các ca này
// vượt 5 s dù mã đúng. Đặt trần rõ cho cả app (quy ước PO 24/11/2026); beforeAll dựng container vẫn giữ 180 s riêng.
// Khi @sires/testing có hằng timeout chung thì thay hai số dưới bằng hằng đó.
export default defineConfig({
  test: {
    testTimeout: 60_000,
    hookTimeout: 180_000,
    // AppModule đọc khóa service-auth khi nạp; khóa thử dẫn xuất từ seed này.
    env: { SERVICE_AUTH_DEV_SEED: 'audit-test-service-auth-seed' },
  },
});
