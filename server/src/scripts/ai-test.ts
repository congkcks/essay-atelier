import "dotenv/config";
import { loadConfig } from "../config/env";
import { isPlaceholderApiKey, maskApiKey } from "../ai-provider/model-selector";
import { ShopAiKeyGeminiService } from "../ai-provider/shopaikey-gemini.service";
import { ShopAiKeyError } from "../ai-provider/shopaikey-gemini.types";

async function main() {
  const cfg = loadConfig();

  console.log("=== ShopAIKey Gemini Connection & Models Test ===");
  console.log(`Base URL : ${cfg.shopAiKeyBaseUrl}`);
  console.log(`Model cfg: ${cfg.shopAiKeyModel}`);
  console.log(`API Key  : ${maskApiKey(cfg.shopAiKeyApiKey)}`);

  if (isPlaceholderApiKey(cfg.shopAiKeyApiKey)) {
    console.error("\n[CHƯA CẤU HÌNH] Không tìm thấy SHOPAIKEY_API_KEY hợp lệ trong file .env.");
    console.error("Hướng dẫn:");
    console.error("  1. Mở file .env ở thư mục gốc dự án.");
    console.error("  2. Điền key của bạn vào dòng: SHOPAIKEY_API_KEY=your_actual_key");
    console.error("  3. Chạy lại lệnh: npm run ai:test");
    process.exit(1);
  }

  const client = new ShopAiKeyGeminiService();

  try {
    const result = await client.listModels({ forceRefresh: true });
    console.log(
      `\n[GET /v1beta/models] HTTP ${result.httpStatus ?? 200} | Latency: ${result.latencyMs ?? 0}ms | Tổng model: ${result.models.length}`,
    );

    if (result.models.length === 0) {
      console.error("\n[CẢNH BÁO] Danh sách model trả về rỗng. Không thể chọn model.");
      process.exit(1);
    }

    console.log("\nDanh sách model khả dụng:");
    for (const m of result.models) {
      const limits = `in=${m.inputTokenLimit ?? "?"} / out=${m.outputTokenLimit ?? "?"}`;
      const methods = m.supportedGenerationMethods.join(", ") || "none";
      const tag = m.eligibleForAuto ? "[AUTO-OK]" : "[SKIP-AUTO]";
      console.log(`  - ${m.id} (${m.displayName}) | ${limits} | methods=[${methods}] ${tag}`);
    }

    if (!result.selectedModel) {
      console.error(`\n[KHÔNG CHỌN ĐƯỢC MODEL] ${result.selectionReason}`);
      process.exit(1);
    }

    console.log("\nModel được lựa chọn:");
    console.log(`  ID          : ${result.selectedModel.id}`);
    console.log(`  Display Name: ${result.selectedModel.displayName}`);
    console.log(`  Input Limit : ${result.selectedModel.inputTokenLimit ?? "chưa xác định"}`);
    console.log(`  Output Limit: ${result.selectedModel.outputTokenLimit ?? "chưa xác định"}`);
    console.log(`  Lý do       : ${result.selectionReason}`);
    console.log("\n[OK] Kết nối ShopAIKey và lấy danh sách model thành công.");
  } catch (err) {
    if (err instanceof ShopAiKeyError) {
      console.error(
        `\n[LỖI ${err.code}]${err.httpStatus ? ` (HTTP ${err.httpStatus})` : ""}: ${err.message}`,
      );
      if (err.options?.detail) {
        console.error(`Chi tiết từ proxy: ${err.options.detail}`);
      }
      process.exit(1);
    }
    console.error("\n[LỖI KHÔNG XÁC ĐỊNH]", err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

void main();
