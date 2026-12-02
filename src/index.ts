import { Plugin } from "@opencode/plugin";

import { dispatchSearch } from "./providers/index.js";
import { resolveSearchRoute } from "./config.js";
import { DefaultModel } from "./types.js";

// ── Constants ──────────────────────────────────────────────────────────

const NO_PENDING = 0;
const PLUGIN_ID = "opencode-websearch";
const PROVIDER_ID = "native";
const WEBSEARCH_TOOL_ID = "websearch";
const PROVIDER_NAME = "Model-native search";

// ── Plugin ─────────────────────────────────────────────────────────────

// oxlint-disable-next-line import/no-default-export -- plugin entry point requires default export
export default Plugin.define({
  id: PLUGIN_ID,
  async setup(ctx) {
    /*
     * The search backend receives no session info, so bind it by session ID: record each session's
     * model, and which session issued each pending query (claimed again in execute below).
     */
    const sessionModels = new Map<string, DefaultModel>();
    const pendingQueries = new Map<string, string[]>();

    await ctx.session.hook("model.request", (input) => {
      if (input.kind === "primary") {
        sessionModels.set(input.sessionID, {
          modelID: input.model.id,
          providerID: input.model.providerID,
        });
      }
    });
    await ctx.tool.hook("execute.before", (input) => {
      if (input.tool === WEBSEARCH_TOOL_ID) {
        const { query } = input.input as { query: string };
        pendingQueries.set(query, [...(pendingQueries.get(query) ?? []), input.sessionID]);
      }
    });

    await ctx.websearch.transform((editor) => {
      editor.add({
        execute: async ({ query }, { signal }) => {
          const sessionID = pendingQueries.get(query)?.shift();
          if (pendingQueries.get(query)?.length === NO_PENDING) {
            pendingQueries.delete(query);
          }
          const route = await resolveSearchRoute(
            ctx,
            (sessionID && sessionModels.get(sessionID)) || null,
          );
          return dispatchSearch(
            route.resolution.type,
            {
              ...route.resolution.credentials,
              model: route.modelID,
              modelBaseURL: route.modelBaseURL,
              providerHeaders: route.resolution.headers,
            },
            query,
            signal,
          );
        },
        id: PROVIDER_ID,
        name: PROVIDER_NAME,
      });

      if (editor.default.get() === undefined) {
        editor.default.set(PROVIDER_ID);
      }
    });
  },
});
