export type Model = { id: string; shutdown_date?: string | null };

// OpenAI's cheapest current model. Picking an icon asks little of it.
export const defaultModel = "gpt-6-luna";

export function savedModel() {
  return localStorage.getItem("ai-model") || defaultModel;
}

// The list has every kind of model and doesn't say which can chat. Hide the
// kinds that can't, and dated snapshots of the others.
const unsuitable =
  /-(audio|chat-latest|codex|cyber|image|instruct|live|oss|preview|pro|realtime|research|search|transcribe|tts)\b|-\d{4}(-\d{2}-\d{2})?$/;

/** What to offer, with the chosen model and the default always included. */
export function modelChoices(
  models: Model[] | undefined,
  chosen: string,
  today = new Date().toISOString().slice(0, 10),
) {
  const running = (models ?? []).filter(
    ({ id, shutdown_date }) =>
      id.startsWith("gpt-") &&
      !unsuitable.test(id) &&
      !(shutdown_date && shutdown_date <= today),
  );
  const choices = running.map(({ id, shutdown_date }) => ({
    id,
    note: shutdown_date
      ? "ends " +
        new Date(shutdown_date + "T00:00").toLocaleDateString(undefined, {
          dateStyle: "medium",
        })
      : id === defaultModel
        ? "default"
        : "",
  }));
  for (const id of new Set([defaultModel, chosen]))
    if (!choices.some((choice) => choice.id === id))
      choices.unshift({
        id,
        note: models ? "unavailable" : id === defaultModel ? "default" : "",
      });
  return choices;
}
