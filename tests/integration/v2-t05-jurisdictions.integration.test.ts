import crypto from "node:crypto";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assertJurisdictionAllowed,
  checkJurisdictionPolicy,
  listJurisdictionPolicies,
  normalizeIsoCountryCode,
  upsertJurisdictionPolicy,
} from "@/modules/legal";
import { createDatabase } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { assertIsolatedTestEnv } from "../helpers/env-guard";

const { databaseUrl: BASE_TEST_DB_URL } = assertIsolatedTestEnv();
const FULL_DRIZZLE_DIR = path.join(process.cwd(), "drizzle");

function buildDbUrl(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

describe("V2-T05 ISO 3166-1 地区准入开关与四类地区语义隔离集成测试", () => {
  let adminPool: Pool;
  const createdDbs: string[] = [];
  const createdPools: Pool[] = [];

  async function createScratchDb(prefix: string) {
    const dbName = `hp_t05_${prefix}_${crypto.randomBytes(4).toString("hex")}`;
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    createdDbs.push(dbName);
    const url = buildDbUrl(BASE_TEST_DB_URL, dbName);
    const pool = new Pool({ connectionString: url });
    createdPools.push(pool);
    await runMigrationsWithLock(pool, { migrationsFolder: FULL_DRIZZLE_DIR });
    return { pool, db: createDatabase(pool) };
  }

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
    await adminPool.query("SELECT 1");
  });

  afterAll(async () => {
    for (const pool of createdPools) {
      await pool.end().catch(() => undefined);
    }
    for (const dbName of createdDbs) {
      await adminPool.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [dbName]
      );
      await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    }
    await adminPool.end();
  });

  it("未配置地区默认拒绝商家入驻（403 JURISDICTION_RESTRICTED），IP 不可冒充法定声明地，支持四类地区组合检查", async () => {
    const { db } = await createScratchDb("gate");

    // 1. 合法/非法 ISO 2位国家代码校验
    expect(normalizeIsoCountryCode(" sg ")).toBe("SG");
    expect(() => normalizeIsoCountryCode("CHN")).toThrowError();
    expect(() => normalizeIsoCountryCode("1A")).toThrowError();

    // 2. 初始空表：任意未配置地区返回 configured=false 且全部禁止，绝不预设开放国家
    const unconfigured = await checkJurisdictionPolicy(db, "SG");
    expect(unconfigured).toMatchObject({
      countryCode: "SG",
      configured: false,
      individualMerchantEnabled: false,
      businessMerchantEnabled: false,
      tradeEnabled: false,
      minimumAge: null,
      privacyRequestSlaDays: null,
    });
    expect("notes" in unconfigured).toBe(false);

    await expect(
      assertJurisdictionAllowed(db, {
        capability: "individual_merchant",
        accountResidenceCountryCode: "SG",
      })
    ).rejects.toMatchObject({ code: "JURISDICTION_RESTRICTED", status: 403 });

    // 3. 配置 SG（仅开个人/交易，不开企业商家）与 US（双开且设年龄/SLA）
    const sgSaved = await upsertJurisdictionPolicy(
      { db },
      {
        countryCode: "sg",
        individualMerchantEnabled: true,
        businessMerchantEnabled: false,
        tradeEnabled: true,
        minimumAge: 18,
        privacyRequestSlaDays: 30,
        notes: "内部合规：新加坡开放个人入驻",
      }
    );
    expect(sgSaved.previous).toBeNull();
    expect(sgSaved.current.countryCode).toBe("SG");

    await upsertJurisdictionPolicy(
      { db },
      {
        countryCode: "US",
        individualMerchantEnabled: true,
        businessMerchantEnabled: true,
        tradeEnabled: true,
        minimumAge: 18,
        privacyRequestSlaDays: 45,
        notes: "内部合规：美国全开放",
      }
    );

    // 4. IP 即使为已开放的 US，也绝不允许代替未声明或受限的声明居住地/企业注册地
    await expect(
      assertJurisdictionAllowed(db, {
        capability: "individual_merchant",
        accountResidenceCountryCode: null,
        auxiliaryIpCountryCode: "US",
      })
    ).rejects.toMatchObject({ code: "JURISDICTION_RESTRICTED", status: 403 });

    // 企业商家申请时，居住地 SG 与注册地 US 均需核验：SG 未开企业商家 => 必须阻断
    await expect(
      assertJurisdictionAllowed(db, {
        capability: "business_merchant",
        accountResidenceCountryCode: "SG",
        merchantRegistrationCountryCode: "US",
        auxiliaryIpCountryCode: "US",
      })
    ).rejects.toMatchObject({ code: "JURISDICTION_RESTRICTED", status: 403 });

    // 个人商家：居住地与证件地均为 SG，IP 为 US => 允许准入并标记 ipCountryMismatch 辅助风控提示
    const allowed = await assertJurisdictionAllowed(db, {
      capability: "individual_merchant",
      accountResidenceCountryCode: "SG",
      identityDocumentCountryCode: "SG",
      auxiliaryIpCountryCode: "US",
    });
    expect(allowed.checkedCountryCodes).toEqual(["SG"]);
    expect(allowed.ipCountryMismatch).toBe(true);

    // 5. 管理列表包含内部 notes，公开 check 绝不泄露 notes
    const adminList = await listJurisdictionPolicies(db);
    expect(adminList).toHaveLength(2);
    expect(adminList.find((p) => p.countryCode === "SG")?.notes).toContain("新加坡");

    const publicSg = await checkJurisdictionPolicy(db, "SG");
    expect("notes" in publicSg).toBe(false);
    expect(publicSg.individualMerchantEnabled).toBe(true);
    expect(publicSg.businessMerchantEnabled).toBe(false);
  });
});
