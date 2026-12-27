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
        id: `browser-runtime-error:${encodeURIComponent(url)}:${encodeErrorMessage(error.message)}`,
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

function encodeErrorMessage(message: string): string {
  try {
    return encodeURIComponent(message);
  } catch {
    // encodeURIComponent throws on lone UTF-16 surrogates from page errors.
    return encodeURIComponent(JSON.stringify(message));
  }
}
