// The iOS keyboard covers the page without resizing it. Tell the stylesheet
// which part can be seen, so that dialogs stay clear of the keyboard.
const viewport = window.visualViewport;
function fit() {
  const { style, dataset } = document.documentElement;
  style.setProperty("--visible-top", viewport!.offsetTop + "px");
  style.setProperty("--visible-height", viewport!.height + "px");
  dataset.keyboard = String(window.innerHeight - viewport!.height > 120);
}
if (viewport) {
  fit();
  viewport.addEventListener("scroll", fit);
  viewport.addEventListener("resize", () => {
    fit();
    // The dialog has just changed height. Keep the text being edited in it.
    const field = document.activeElement;
    if (!field?.closest("dialog")) return;
    const text = field.matches("input")
      ? field
      : getSelection()?.focusNode?.parentElement;
    if (text && field.contains(text)) text.scrollIntoView({ block: "nearest" });
  });
}
