import "dotenv/config";
import { z } from "zod";
import { loadConfig } from "../config/env";
import { isPlaceholderApiKey, maskApiKey } from "../ai-provider/model-selector";
import { ShopAiKeyGeminiService } from "../ai-provider/shopaikey-gemini.service";
import { ShopAiKeyError } from "../ai-provider/shopaikey-gemini.types";

const pingSchema = z.object({
  ok: z.boolean(),
});

async function main() {
  const cfg = loadConfig();

  console.log("=== ShopAIKey Gemini GenerateContent Smoke Test ===");
  console.log(`Base URL : ${cfg.shopAiKeyBaseUrl}`);
  console.log(`Model cfg: ${cfg.shopAiKeyModel}`);
  console.log(`API Key  : ${maskApiKey(cfg.shopAiKeyApiKey)}`);

  if (isPlaceholderApiKey(cfg.shopAiKeyApiKey)) {
    console.error("\n[CHƯA CẤU HÌNH] Không tìm thấy SHOPAIKEY_API_KEY hợp lệ trong file .env.");
    console.error("Hãy mở file .env, điền SHOPAIKEY_API_KEY rồi chạy lại: npm run ai:test:generate");
    process.exit(1);
  }

  const client = new ShopAiKeyGeminiService();

  let selectedModelId: string;
  try {
    const modelsRes = await client.listModels({ forceRefresh: true });
    console.log(
      `\n[Bước 1: GET /v1beta/models] OK (HTTP ${modelsRes.httpStatus ?? 200}, ${modelsRes.latencyMs ?? 0}ms, ${modelsRes.models.length} models)`,
    );
    if (!modelsRes.selectedModel) {
      console.error(`[CHỌN MODEL THẤT BẠI] ${modelsRes.selectionReason}`);
      process.exit(1);
    }
    selectedModelId = modelsRes.selectedModel.id;
    console.log(`Model được chọn: ${selectedModelId} (${modelsRes.selectionReason})`);
  } catch (err) {
    if (err instanceof ShopAiKeyError) {
      console.error(
        `\n[Bước 1 THẤT BẠI - ${err.code}]${err.httpStatus ? ` (HTTP ${err.httpStatus})` : ""}: ${err.message}`,
      );
      process.exit(1);
    }
    throw err;
  }

  console.log(`\n[Bước 2: POST /v1beta/models/${selectedModelId}:generateContent] Đang gửi 1 request ngắn...`);
  try {
    const res = await client.generateContentJson({
      systemInstruction: 'Return ONLY valid JSON: {"ok":true}',
      userPrompt: 'Respond with {"ok":true}',
      schema: pingSchema,
      model: selectedModelId,
      temperature: 0,
      maxOutputTokens: 48,
      responseMimeType: "application/json",
      thinkingBudget: 0,
    });

    console.log("\n=== Kết quả generateContent ===");
    console.log(`HTTP Status    : ${res.httpStatus}`);
    console.log(`Model          : ${res.model}`);
    console.log(`Latency        : ${res.latencyMs}ms`);
    console.log(`Finish Reason  : ${res.finishReason}`);
    console.log(`Input Tokens   : ${res.usage.promptTokenCount}`);
    console.log(`Output Tokens  : ${res.usage.candidatesTokenCount}`);
    console.log(`Total Tokens   : ${res.usage.totalTokenCount}`);
    if (res.usage.thoughtsTokenCount > 0) {
      console.log(`Thoughts Tokens: ${res.usage.thoughtsTokenCount}`);
    }
    if (res.compatibilityFallbackUsed) {
      console.log("Compatibility  : Proxy không hỗ trợ một tham số generationConfig tùy chọn, đã tự động thích nghi.");
    }
    console.log(`JSON Result    : ${JSON.stringify(res.data)}`);
    console.log("\n[OK] Model thực sự sinh nội dung thành công.");
  } catch (err) {
    if (err instanceof ShopAiKeyError) {
      console.error("\n[Bước 2 THẤT BẠI] API key lấy được danh sách model nhưng generateContent thất bại!");
      console.error(
        `Mã lỗi: ${err.code}${err.httpStatus ? ` (HTTP ${err.httpStatus})` : ""}: ${err.message}`,
      );
      if (err.options?.detail) {
        console.error(`Chi tiết: ${err.options.detail}`);
      }
      process.exit(1);
    }
    console.error("\n[LỖI KHÔNG XÁC ĐỊNH]", err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

void main();
