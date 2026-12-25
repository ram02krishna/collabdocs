import * as Y from 'yjs';

export interface DocBlock {
  type: 'heading' | 'subheading' | 'paragraph' | 'bullets' | 'code';
  text: string;
  items: string[];
}

function element(name: string, children: Array<Y.XmlElement | Y.XmlText>): Y.XmlElement {
  const node = new Y.XmlElement(name);
  node.insert(0, children);
  return node;
}

const textNode = (value: string) => (value ? [new Y.XmlText(value)] : []);
const paragraph = (value: string) => element('paragraph', textNode(value));

function toNode(block: DocBlock): Y.XmlElement | null {
  if (block.type === 'bullets') {
    const items = block.items.filter((item) => item.trim());
    if (items.length === 0) return null;
    return element(
      'bulletList',
      items.map((item) => element('listItem', [paragraph(item)])),
    );
  }
  if (!block.text.trim()) return null;
  if (block.type === 'paragraph') return paragraph(block.text);
  if (block.type === 'code') return element('codeBlock', textNode(block.text));
  const heading = element('heading', textNode(block.text));
  // TipTap expects a number here; Yjs types only declare strings.
  heading.setAttribute('level', (block.type === 'heading' ? 2 : 3) as unknown as string);
  return heading;
}

/** Builds a new editor document, in the node format TipTap stores, as one Yjs update. */
export function blocksToUpdate(blocks: DocBlock[]): Uint8Array {
  const doc = new Y.Doc();
  const nodes = blocks.map(toNode).filter((node): node is Y.XmlElement => node !== null);
  doc.getXmlFragment('content').insert(0, nodes);
  const update = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return update;
}
