import { describe, expect, test } from "bun:test";

import { pickModel, scanProviders, withModelRuntime, withModelSearchType } from "../src/config.js";
import { ProviderResolution } from "../src/types.js";

const SINGLE_RESULT = 1;

const resolution = (
  providerID: string,
  overrides: Partial<ProviderResolution> = {},
): ProviderResolution => ({
  credentials: { apiKey: "key" },
  providerID,
  type: "openai",
  ...overrides,
});

describe("model selection", () => {
  test("prefers a locked model over the default", () => {
    const picked = pickModel(
      [
        resolution("openai"),
        resolution("anthropic", { lockedModel: "claude-search", type: "anthropic" }),
      ],
      { modelID: "gpt-default", providerID: "openai" },
    );

    expect(picked?.modelID).toBe("claude-search");
    expect(picked?.resolution.providerID).toBe("anthropic");
  });

  test("searches with the session model even when another model is locked", () => {
    const locked = { ...resolution("anthropic"), lockedModel: "claude-sonnet-5-5" };
    const session = { modelID: "claude-opus-5-5", providerID: "anthropic" };

    expect(
      pickModel(
        [locked, resolution("openai")],
        { modelID: "gpt-6.2-sol", providerID: "openai" },
        session,
      )?.modelID,
    ).toBe("claude-opus-5-5");
  });

  test("uses a locked model when the session provider is unsupported", () => {
    const locked = { ...resolution("anthropic"), lockedModel: "claude-sonnet-5-5" };
    const picked = pickModel([locked], null, {
      modelID: "seaglass-alpha-free",
      providerID: "other",
    });

    expect(picked?.modelID).toBe("claude-sonnet-5-5");
  });

  test("falls back to the default when the session provider is unsupported", () => {
    const picked = pickModel(
      [resolution("openai")],
      { modelID: "gpt-6.2-sol", providerID: "openai" },
      { modelID: "seaglass-alpha-free", providerID: "other" },
    );

    expect(picked?.modelID).toBe("gpt-6.2-sol");
  });

  test("uses the V2 default model when its provider is supported", () => {
    const picked = pickModel([resolution("openai")], {
      modelID: "gpt-default",
      providerID: "openai",
    });

    expect(picked?.modelID).toBe("gpt-default");
  });

  test("picks nothing when the default provider is unsupported and no model is locked", () => {
    const picked = pickModel([resolution("openai")], {
      modelID: "other-default",
      providerID: "other",
    });

    expect(picked).toBeNull();
  });
});

describe("V2 provider scanning", () => {
  test("reads model settings and uses the upstream model ID", () => {
    const scanned = scanProviders(
      [
        {
          id: "openai",
          package: "@opencode/ai/providers/openai",
          settings: { apiKey: "key", baseURL: "https://api.openai.com/v1" },
        },
      ],
      [
        {
          enabled: true,
          modelID: "gpt-upstream",
          providerID: "openai",
          settings: { websearch: "always" },
        },
        {
          enabled: true,
          modelID: "gpt-second-upstream",
          providerID: "openai",
          settings: { websearch: "always" },
        },
      ],
    );

    const [first] = scanned;
    expect(scanned).toHaveLength(SINGLE_RESULT);
    expect(first?.lockedModel).toBe("gpt-upstream");
  });

  test("ignores models disabled in V2", () => {
    const scanned = scanProviders(
      [{ id: "openai", package: "@opencode/ai/providers/openai" }],
      [
        {
          enabled: false,
          modelID: "gpt-disabled",
          providerID: "openai",
          settings: { websearch: "always" },
        },
      ],
    );

    const [first] = scanned;
    expect(first?.lockedModel).toBeUndefined();
  });
});

describe("picked model runtime", () => {
  test("attaches the picked model's own base URL", () => {
    const picked = withModelRuntime(
      {
        modelID: "claude-haiku-5-5",
        resolution: resolution("opencode-go", { type: "opencode-go" }),
      },
      [
        {
          enabled: true,
          modelID: "claude-haiku-5-5",
          providerID: "other",
          settings: { baseURL: "https://other.example.com" },
        },
        {
          enabled: true,
          modelID: "claude-haiku-5-5",
          providerID: "opencode-go",
          settings: { baseURL: "https://opencode.ai/inference/go/anthropic/v1" },
        },
      ],
    );

    expect(picked.modelBaseURL).toBe("https://opencode.ai/inference/go/anthropic/v1");
  });
});

describe("model search type", () => {
  const providers = [
    { id: "gateway", package: "", settings: { baseURL: "https://gw.example.com/v1" } },
  ];
  const picked = {
    modelID: "gpt-6.2-sol",
    resolution: resolution("gateway", {
      credentials: { apiKey: "key", baseURL: "https://gw.example.com" },
      type: "anthropic",
    }),
  };

  test("keeps the provider type when the model sets none", () => {
    const result = withModelSearchType(
      picked,
      [{ enabled: true, modelID: "gpt-6.2-sol", providerID: "gateway" }],
      providers,
    );

    expect(result.resolution.type).toBe("anthropic");
  });

  test("lets a model override the type and re-derives the base URL", () => {
    const result = withModelSearchType(
      picked,
      [
        {
          enabled: true,
          modelID: "gpt-6.2-sol",
          providerID: "gateway",
          settings: { websearchType: "openai" },
        },
      ],
      providers,
    );

    expect(result.resolution.type).toBe("openai");
    expect(result.resolution.credentials.baseURL).toBe("https://gw.example.com/v1");
  });

  test("ignores an unknown type", () => {
    const result = withModelSearchType(
      picked,
      [
        {
          enabled: true,
          modelID: "gpt-6.2-sol",
          providerID: "gateway",
          settings: { websearchType: "chatgpt" },
        },
      ],
      providers,
    );

    expect(result.resolution.type).toBe("anthropic");
  });
});
