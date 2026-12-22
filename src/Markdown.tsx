import { useLayoutEffect, useRef, type RefObject } from "react";
import { EditorState, type Extension, type Range } from "@codemirror/state";
import {
  EditorView,
  Decoration,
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
    return () => {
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
    if (view && view.state.doc.toString() !== props.value) {
      view.setState(
        EditorState.create({
          doc: props.value,
          extensions: extensions.current,
        }),
      );
    }
  }, [props.value, editor]);
  return <div className="markdown" ref={mount} />;
}
