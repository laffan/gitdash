import { useLayoutEffect, useRef, type RefObject } from "react";
import { EditorState, type Extension, type Range } from "@codemirror/state";
import {
  EditorView,
  Decoration,
  drawSelection,
  ViewPlugin,
  keymap,
  placeholder,
  type ViewUpdate,
} from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { markdown } from "@codemirror/lang-markdown";
import { history, historyKeymap, defaultKeymap } from "@codemirror/commands";
import { GFM } from "@lezer/markdown";

const marks: Record<string, string> = {
  StrongEmphasis: "strong",
  Emphasis: "em",
  Strikethrough: "strike",
  InlineCode: "code",
  CodeText: "code",
  Link: "link",
  Blockquote: "quote",
};
// Keep Markdown in the document. Reveal delimiters on the line being edited.
function decorate(view: EditorView) {
  const ranges: Range<Decoration>[] = [];
  const { state } = view;
  const active = view.hasFocus
    ? state.doc.lineAt(state.selection.main.head)
    : null;
  syntaxTree(state).iterate({
    from: view.viewport.from,
    to: view.viewport.to,
    enter({ name, from, to, node }) {
      if (from === to) return;
      // A bullet without text yet. Markdown takes it for the underline that
      // makes a heading of the line above.
      const underline =
        name === "SetextHeading2"
          ? node.lastChild
          : node.parent?.name === "SetextHeading2"
            ? node
            : null;
      if (underline?.name === "HeaderMark" && underline.to - underline.from === 1)
        return;
      const style = /^(ATX|Setext)Heading/.test(name) ? "strong" : marks[name];
      if (style)
        ranges.push(Decoration.mark({ class: "md-" + style }).range(from, to));
      if (active && from <= active.to && to >= active.from) return;
      if (
        [
          "HeaderMark",
          "EmphasisMark",
          "StrikethroughMark",
          "CodeMark",
          "QuoteMark",
          "LinkMark",
        ].includes(name) ||
        (name === "URL" && node.parent?.name === "Link")
      ) {
        const line = state.doc.lineAt(from);
        if (to > line.to) return;
        if (name === "HeaderMark" || name === "QuoteMark")
          to += state.sliceDoc(to, line.to).match(/^ +/)?.[0].length ?? 0;
        ranges.push(Decoration.replace({}).range(from, to));
      }
    },
  });
  return Decoration.set(ranges, true);
}
const preview = ViewPlugin.fromClass(
  class {
    decorations;
    constructor(view: EditorView) {
      this.decorations = decorate(view);
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged ||
        update.focusChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      )
        this.decorations = decorate(update.view);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

type Props = {
  value: string;
  label: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  onBlur?: () => void;
  editor?: RefObject<EditorView | null>;
};
export function Markdown(props: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const own = useRef<EditorView | null>(null);
  const editor = props.editor ?? own;
  const extensions = useRef<Extension[]>([]);
  const latest = useRef(props);
  latest.current = props;
  useLayoutEffect(() => {
    extensions.current = [
      EditorState.readOnly.of(!!props.disabled),
      EditorView.editable.of(!props.disabled),
      EditorView.contentAttributes.of({
        "aria-label": props.label,
        "aria-multiline": "true",
        spellcheck: "true",
      }),
      EditorView.lineWrapping,
      // Anchor the caret to the rendered text inside the scrolling editor.
      drawSelection({ drawRangeCursor: false }),
      history(),
      markdown({ extensions: GFM }),
      preview,
      placeholder("Add a note…"),
      keymap.of([...historyKeymap, ...defaultKeymap]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged)
          latest.current.onChange(update.state.doc.toString());
      }),
      EditorView.domEventHandlers({
        blur: () => {
          latest.current.onBlur?.();
        },
      }),
    ];
    const view = new EditorView({
      parent: mount.current!,
      doc: latest.current.value,
      extensions: extensions.current,
    });
    editor.current = view;
    // WebKit may restore the editing session before its viewport has settled.
    let frame = 0;
    function refreshCaret() {
      cancelAnimationFrame(frame);
      if (document.hidden) return;
      frame = requestAnimationFrame(() => {
        if (!view.hasFocus || view.composing) return;
        view.requestMeasure();
        // Reposition the cursor layer even when the selection offset is unchanged.
        view.dispatch({ selection: view.state.selection });
      });
    }
    window.addEventListener("focus", refreshCaret);
    window.addEventListener("pageshow", refreshCaret);
    document.addEventListener("visibilitychange", refreshCaret);
    window.visualViewport?.addEventListener("resize", refreshCaret);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("focus", refreshCaret);
      window.removeEventListener("pageshow", refreshCaret);
      document.removeEventListener("visibilitychange", refreshCaret);
      window.visualViewport?.removeEventListener("resize", refreshCaret);
      view.destroy();
      editor.current = null;
    };
  }, [props.disabled, editor]);
  useLayoutEffect(() => {
    editor.current?.contentDOM.setAttribute("aria-label", props.label);
  }, [props.label, editor]);
  useLayoutEffect(() => {
    const view = editor.current;
    // Only reset undo history after a real external change, e.g. an accepted sync.
    const before = view?.state.doc.toString();
    if (view && before !== props.value) {
      // Sync can add another version around the text. Stay in this one.
      const start = before ? Math.max(0, props.value.indexOf(before)) : 0;
      const place = (offset: number) =>
        Math.min(start + offset, props.value.length);
      const { anchor, head } = view.state.selection.main;
      view.setState(
        EditorState.create({
          doc: props.value,
          selection: { anchor: place(anchor), head: place(head) },
          extensions: extensions.current,
        }),
      );
    }
  }, [props.value, editor]);
  return <div className="markdown" ref={mount} />;
}
