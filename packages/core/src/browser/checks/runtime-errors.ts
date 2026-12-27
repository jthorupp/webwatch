import type { BrowserCheck } from "../types.js";

export const runtimeErrorsCheck: BrowserCheck = {
  id: "runtime-errors",
  evaluate(observation) {
    const sourceUrl = observation.finalUrl ?? observation.url;
    const errors = [...new Map(observation.runtimeErrors.map((error) => [
      `${error.sourceUrl ?? sourceUrl}\0${error.message}`,
      error,
    ])).values()];
    return errors.map((error) => {
      const url = error.sourceUrl ?? sourceUrl;
      return {
        id: `browser-runtime-error:${encodeURIComponent(url)}:${encodeURIComponent(error.message)}`,
        type: "browser-runtime-error",
        severity: "error",
        status: "failed",
        url,
        message: `Uncaught JavaScript error: ${error.message}`,
        evidence: { sourceUrls: [sourceUrl], error: error.message },
      };
    });
  },
};
