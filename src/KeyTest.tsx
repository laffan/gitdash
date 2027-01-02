import { useState, type RefObject } from "react";
import { Check } from "lucide-react";

/**
 * Tries the key typed in a field, or the saved one when the field is empty.
 * The test gets null for the saved one. It resolves to how the key works, such
 * as "with a model", or rejects with what is wrong.
 */
export function useKeyTest(
  input: RefObject<HTMLInputElement | null>,
  saved: boolean,
  name: "key" | "token",
  test: (typed: string | null) => Promise<string>,
) {
  const [running, wait] = useState(false);
  const [outcome, set] = useState<{ ok: boolean; text: string }>();
  async function run() {
    const field = input.current!;
    const typed = field.value.trim() || null;
    if (!typed && !saved) {
      field.reportValidity();
      return;
    }
    set(undefined);
    wait(true);
    let result;
    try {
      const how = await test(typed);
      result = {
        ok: true,
        text: typed
          ? "This " + name + " works " + how + ". Save it to use it."
          : "The saved " + name + " works " + how + ".",
      };
    } catch (err) {
      result = { ok: false, text: err instanceof Error ? err.message : String(err) };
    }
    wait(false);
    // Say nothing about a key that has been edited or cleared since.
    if ((field.value.trim() || null) === typed) set(result);
  }
  return {
    run,
    running,
    clear: () => set(undefined),
    result: outcome && (
      <p role={outcome.ok ? "status" : "alert"} className="keyTest">
        {outcome.ok && <Check size={15} />}
        {outcome.text}
      </p>
    ),
  };
}
