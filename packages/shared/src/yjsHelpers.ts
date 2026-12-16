import * as Y from 'yjs';

function collectXmlText(node: Y.XmlElement | Y.XmlText | Y.XmlFragment, lines: string[]): void {
  if (node instanceof Y.XmlText) {
    const text = String(node.toString());
    if (text.length > 0) {
      lines.push(text);
    }
    return;
  }

  const children = node.toArray();
  const childLines: string[] = [];
  for (const child of children) {
    if (child instanceof Y.XmlText) {
      const text = String(child.toString());
      if (text.length > 0) childLines.push(text);
    } else if (child instanceof Y.XmlElement) {
      collectXmlText(child, lines);
    }
  }
  if (childLines.length > 0) {
    lines.push(childLines.join(''));
  }
}

/**
 * Extracts readable plain text from a Y.Doc (supporting both TipTap's XmlFragment('content')
 * and plain Y.Text('content')).
 */
export function extractPlainTextFromYDoc(doc: Y.Doc): string {
  const shared = doc.share.get('content');
  if (shared instanceof Y.Text) {
    return shared.toString();
  }

  const fragment = doc.getXmlFragment('content');
  if (fragment.length === 0) {
    return '';
  }

  const lines: string[] = [];
  for (const child of fragment.toArray()) {
    if (child instanceof Y.XmlElement || child instanceof Y.XmlText) {
      collectXmlText(child, lines);
    }
  }
  return lines.join('\n').trim();
}

/**
 * Restores a document forward in time without rewinding CRDT history:
 * loads the target snapshot into a temporary Y.Doc, then replaces the live
 * 'content' fragment/text inside a single Yjs transaction.
 */
export function restoreDocContentFromState(
  liveDoc: Y.Doc,
  versionState: Uint8Array,
  origin: unknown = 'restore',
): void {
  const tempDoc = new Y.Doc();
  try {
    Y.applyUpdate(tempDoc, versionState);
    const tempShared = tempDoc.share.get('content');

    liveDoc.transact(() => {
      if (tempShared instanceof Y.Text) {
        const liveText = liveDoc.getText('content');
        if (liveText.length > 0) {
          liveText.delete(0, liveText.length);
        }
        const restoredText = tempShared.toString();
        if (restoredText.length > 0) {
          liveText.insert(0, restoredText);
        }
        return;
      }

      const oldFragment = tempDoc.getXmlFragment('content');
      const liveFragment = liveDoc.getXmlFragment('content');
      if (liveFragment.length > 0) {
        liveFragment.delete(0, liveFragment.length);
      }

      const clones: Array<Y.XmlElement | Y.XmlText> = [];
      for (const child of oldFragment.toArray()) {
        if (child instanceof Y.XmlElement || child instanceof Y.XmlText) {
          clones.push(child.clone());
        }
      }
      if (clones.length > 0) {
        liveFragment.insert(0, clones);
      }
    }, origin);
  } finally {
    tempDoc.destroy();
  }
}
