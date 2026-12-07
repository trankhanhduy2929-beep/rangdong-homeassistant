import crypto, { randomUUID } from "node:crypto";

import { database, transaction } from "./db";
import { d1Enabled } from "./d1-client";
import { settlePaymentD1 } from "./d1-operations";
import { settlePayment, type VerifiedPayment } from "./payments";

const PAYLOAD_MAX_AGE_MS = 30 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SERVICE_ID = "rangdong";

const PLAN_MAP: Record<string, "monthly" | "lifetime"> = {
  "30d": "monthly",
  lifetime: "lifetime",
};

export class DkoreIntegrationError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
  ) {
    super(message);
    this.name = "DkoreIntegrationError";
  }
}

type Payload = {
  event?: unknown;
  sentAt?: unknown;
  serviceId?: unknown;
  customerEmail?: unknown;
  planId?: unknown;
  amountVnd?: unknown;
  order?: {
    id?: unknown;
    orderCode?: unknown;
    customerEmail?: unknown;
    serviceId?: unknown;
    planId?: unknown;
    amountVnd?: unknown;
    paymentLinkId?: unknown;
    providerReference?: unknown;
    paymentReference?: unknown;
  };
};

type User = { id: string; email: string };
type Plan = { id: string; amount: number; duration_days: number | null };
type Order = {
  id: string;
  user_id: string;
  plan_id: string;
  amount: number;
  status: string;
  payment_link_id: string | null;
  request_id: string;
};

function secret() {
  const value = process.env.DKORE_FULFILLMENT_SECRET?.trim();
  if (!value) {
    throw new DkoreIntegrationError(
      "integration_not_configured",
      "Cổng Rạng Đông chưa được cấu hình kết nối DKore.",
      503,
    );
  }
  return value;
}

function sameSignature(expected: string, received: string) {
  const left = Buffer.from(expected, "utf8");
  const right = Buffer.from(received, "utf8");
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function fresh(value: unknown) {
  if (typeof value !== "string") return false;
  const time = new Date(value).getTime();
  return Number.isFinite(time) && Math.abs(Date.now() - time) <= PAYLOAD_MAX_AGE_MS;
}

function emailValue(value: unknown) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!email || email.length > 320 || !EMAIL_PATTERN.test(email)) {
    throw new DkoreIntegrationError("invalid_email", "Email khách hàng không hợp lệ.", 400);
  }
  return email;
}

function planValue(planIdValue: unknown) {
  const planId = typeof planIdValue === "string" ? planIdValue : "";
  const planCode = PLAN_MAP[planId];
  if (!planCode) {
    throw new DkoreIntegrationError("invalid_plan", "Gói license không hợp lệ.", 400);
  }
  return planCode;
}

export async function verifyDkoreRequest(request: Request, expectedEvent: string): Promise<Payload> {
  const value = secret();
  const signature = request.headers.get("x-dkore-signature")?.trim() || "";
  if (!/^[a-f0-9]{64}$/i.test(signature)) {
    throw new DkoreIntegrationError("invalid_signature", "Chữ ký yêu cầu không hợp lệ.", 401);
  }
  const raw = await request.text();
  if (!raw || raw.length > 64 * 1024) {
    throw new DkoreIntegrationError("invalid_payload", "Dữ liệu yêu cầu không hợp lệ.", 400);
  }
  const expected = crypto.createHmac("sha256", value).update(raw).digest("hex");
  if (!sameSignature(expected, signature.toLowerCase())) {
    throw new DkoreIntegrationError("invalid_signature", "Chữ ký yêu cầu không hợp lệ.", 401);
  }
  let payload: Payload;
  try {
    payload = JSON.parse(raw) as Payload;
  } catch {
    throw new DkoreIntegrationError("invalid_json", "Dữ liệu yêu cầu không hợp lệ.", 400);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new DkoreIntegrationError("invalid_payload", "Dữ liệu yêu cầu không hợp lệ.", 400);
  }
  if (payload.event !== expectedEvent) {
    throw new DkoreIntegrationError("invalid_event", "Loại yêu cầu không hợp lệ.", 400);
  }
  const serviceId = payload.serviceId ?? payload.order?.serviceId;
  if (serviceId !== SERVICE_ID) {
    throw new DkoreIntegrationError("invalid_service", "Yêu cầu không thuộc Rạng Đông.", 400);
  }
  if (!fresh(payload.sentAt)) {
    throw new DkoreIntegrationError("stale_request", "Yêu cầu đã hết hiệu lực.", 401);
  }
  return payload;
}

async function resolveUser(emailRaw: unknown) {
  const email = emailValue(emailRaw);
  const user = (await database().query("SELECT id,email FROM users WHERE lower(email)=lower($1) LIMIT 1", [email])).rows[0] as User | undefined;
  if (!user) {
    throw new DkoreIntegrationError(
      "account_not_found",
      "Chưa có tài khoản Rạng Đông với email này.",
      404,
    );
  }
  return user;
}

async function findOrder(orderCode: number) {
  return (await database().query(
    "SELECT id,user_id,plan_id,amount,status,payment_link_id,request_id FROM orders WHERE order_code=$1 LIMIT 1",
    [orderCode],
  )).rows[0] as Order | undefined;
}

function orderMatches(order: Order, user: User, planCode: string, amount: number, paymentLinkId: string) {
  return (
    order.user_id === user.id &&
    order.plan_id === planCode &&
    order.amount === amount &&
    order.payment_link_id === paymentLinkId
  );
}

async function planRecord(planCode: string) {
  const plan = (await database().query(
    "SELECT id,amount,duration_days FROM plans WHERE id=$1 AND active=true LIMIT 1",
    [planCode],
  )).rows[0] as Plan | undefined;
  if (!plan) {
    throw new DkoreIntegrationError("invalid_plan", "Gói license không hợp lệ.", 400);
  }
  return plan;
}

export async function preflightDkore(payload: Payload) {
  const planCode = planValue(payload.planId);
  const plan = await planRecord(planCode);
  const amount = Number(payload.amountVnd);
  if (!Number.isSafeInteger(amount) || amount !== plan.amount) {
    throw new DkoreIntegrationError("invalid_amount", "Số tiền gói không hợp lệ.", 400);
  }
  const user = await resolveUser(payload.customerEmail);
  return { ok: true, email: user.email };
}

export async function fulfillDkore(payload: Payload) {
  const data = payload.order;
  if (!data || typeof data !== "object") {
    throw new DkoreIntegrationError("invalid_order", "Thông tin đơn hàng không hợp lệ.", 400);
  }
  const orderCode = Number(data.orderCode);
  if (!Number.isSafeInteger(orderCode) || orderCode <= 0) {
    throw new DkoreIntegrationError("invalid_order_code", "Mã đơn hàng không hợp lệ.", 400);
  }
  const planCode = planValue(data.planId);
  const plan = await planRecord(planCode);
  const amount = Number(data.amountVnd);
  if (!Number.isSafeInteger(amount) || amount !== plan.amount) {
    throw new DkoreIntegrationError("invalid_amount", "Số tiền gói không hợp lệ.", 400);
  }
  const paymentLinkId = typeof data.paymentLinkId === "string" ? data.paymentLinkId.trim() : "";
  if (!paymentLinkId || paymentLinkId.length > 200) {
    throw new DkoreIntegrationError("invalid_payment_link", "Mã thanh toán không hợp lệ.", 400);
  }
  const referenceRaw = data.providerReference ?? data.paymentReference ?? paymentLinkId;
  const reference = typeof referenceRaw === "string" ? referenceRaw.trim() : "";
  if (reference.length < 3 || reference.length > 200) {
    throw new DkoreIntegrationError("payment_reference_missing", "Thiếu mã giao dịch.", 400);
  }
  const user = await resolveUser(data.customerEmail);
  let order = await findOrder(orderCode);

  if (order) {
    if (!orderMatches(order, user, planCode, amount, paymentLinkId)) {
      throw new DkoreIntegrationError("order_code_conflict", "Mã đơn đã dùng cho giao dịch khác.", 409);
    }
    if (order.status === "paid") {
      const license = (await database().query("SELECT id FROM licenses WHERE order_id=$1 LIMIT 1", [order.id])).rows[0] as { id: string } | undefined;
      if (license) {
        return { ok: true, ref: license.id, licenseId: license.id, alreadyProcessed: true };
      }
    }
  } else {
    const id = randomUUID();
    const requestId = typeof data.id === "string" && /^[0-9a-f-]{36}$/i.test(data.id)
      ? data.id
      : randomUUID();
    try {
      await database().query(
        `INSERT INTO orders(id,user_id,plan_id,amount,duration_days,order_code,request_id,status,payment_link_id)
         VALUES($1,$2,$3,$4,$5,$6,$7,'pending',$8)`,
        [id, user.id, planCode, amount, plan.duration_days, orderCode, requestId, paymentLinkId],
      );
    } catch (error) {
      order = await findOrder(orderCode);
      if (!order) throw error;
      if (!orderMatches(order, user, planCode, amount, paymentLinkId)) {
        throw new DkoreIntegrationError("order_code_conflict", "Mã đơn đã dùng cho giao dịch khác.", 409);
      }
    }
  }

  if (!order) order = await findOrder(orderCode);
  if (!order) {
    throw new DkoreIntegrationError("order_create_failed", "Không tạo được đơn hàng.", 500);
  }
  const verified: VerifiedPayment = {
    orderCode,
    amount,
    paymentLinkId,
    reference,
  };
  if (d1Enabled()) {
    await settlePaymentD1(verified);
  } else {
    await transaction((client) => settlePayment(client, verified));
  }
  const license = (await database().query("SELECT id FROM licenses WHERE order_id=$1 LIMIT 1", [order.id])).rows[0] as { id: string } | undefined;
  if (!license) {
    throw new DkoreIntegrationError("license_not_created", "Chưa tạo được license cho đơn hàng.", 500);
  }
  return { ok: true, ref: license.id, licenseId: license.id, alreadyProcessed: order.status === "paid" };
}

export function dkoreErrorResponse(error: unknown) {
  if (error instanceof DkoreIntegrationError) {
    return Response.json({ error: error.code, message: error.message }, { status: error.status });
  }
  console.error("DKore Rạng Đông integration failed", {
    error: error instanceof Error ? error.message : "unknown",
  });
  return Response.json(
    { error: "integration_failed", message: "Không xử lý được yêu cầu từ DKore." },
    { status: 500 },
  );
}
