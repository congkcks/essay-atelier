import { Global, Module } from "@nestjs/common";
import { AiProviderService } from "./ai-provider.service";
import { AiTelemetryService } from "./ai-telemetry.service";
import { ShopAiKeyGeminiService } from "./shopaikey-gemini.service";

@Global()
@Module({
  providers: [AiTelemetryService, ShopAiKeyGeminiService, AiProviderService],
  exports: [AiTelemetryService, ShopAiKeyGeminiService, AiProviderService],
})
export class AiProviderModule {}
