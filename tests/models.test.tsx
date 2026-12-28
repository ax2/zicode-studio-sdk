import { expectTypeOf, it } from "vitest";
import type { StudioModel, StudioModelList, StudioModels } from "../core";

it("keeps the optional model capability independent of chat and credentials", () => {
  expectTypeOf<keyof StudioModels>().toEqualTypeOf<"load" | "select" | "request" | "openSettings">();
  expectTypeOf<keyof StudioModel>().toEqualTypeOf<"provider" | "modelId" | "name" | "supportsImages" | "fingerprint">();
  expectTypeOf<StudioModels["load"]>().toEqualTypeOf<() => Promise<StudioModelList>>();
  expectTypeOf<StudioModels["select"]>().toBeCallableWith(null, "revision");
  type Request = Parameters<StudioModels["request"]>[0];
  expectTypeOf<Request["confirmed"]>().toEqualTypeOf<true>();
  expectTypeOf<Request["fingerprint"]>().toEqualTypeOf<string>();
  expectTypeOf<Request["signal"]>().toEqualTypeOf<AbortSignal | undefined>();
});
