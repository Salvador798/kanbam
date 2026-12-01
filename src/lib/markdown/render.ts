import type { MdBlock, MdInline } from './parse.ts';

function renderInlines(nodes: readonly MdInline[], doc: Document, parent: Node): void {
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
        parent.appendChild(doc.createTextNode(node.value));
        break;
      case 'br':
        parent.appendChild(doc.createElement('br'));
        break;
      case 'code': {
        const el = doc.createElement('code');
        el.textContent = node.value;
        parent.appendChild(el);
        break;
      }
      case 'strong':
      case 'em': {
        const el = doc.createElement(node.type);
        renderInlines(node.children, doc, el);
        parent.appendChild(el);
        break;
      }
      case 'link': {
        const el = doc.createElement('a');
        el.setAttribute('href', node.href);
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer nofollow');
        renderInlines(node.children, doc, el);
        parent.appendChild(el);
        break;
      }
      default: {
        const unreachable: never = node;
        throw new Error(`Unhandled inline node: ${JSON.stringify(unreachable)}`);
      }
    }
  }
}

function renderBlocks(blocks: readonly MdBlock[], doc: Document, parent: Node): void {
  for (const block of blocks) {
    switch (block.type) {
      case 'paragraph': {
        const el = doc.createElement('p');
        renderInlines(block.children, doc, el);
        parent.appendChild(el);
        break;
      }
      case 'code': {
        const pre = doc.createElement('pre');
        const code = doc.createElement('code');
        if (block.lang !== null) {
          code.setAttribute('data-lang', block.lang);
        }
        code.textContent = block.value;
        pre.appendChild(code);
        parent.appendChild(pre);
        break;
      }
      case 'quote': {
        const el = doc.createElement('blockquote');
        renderBlocks(block.children, doc, el);
        parent.appendChild(el);
        break;
      }
      case 'list': {
        const list = doc.createElement(block.ordered ? 'ol' : 'ul');
        for (const item of block.items) {
          const li = doc.createElement('li');
          renderBlocks(item, doc, li);
          list.appendChild(li);
        }
        parent.appendChild(list);
        break;
      }
      default: {
        const unreachable: never = block;
        throw new Error(`Unhandled block node: ${JSON.stringify(unreachable)}`);
      }
    }
  }
}

/** Builds DOM with createElement/textContent only (never innerHTML). */
export function renderMarkdown(blocks: readonly MdBlock[], doc: Document = document): DocumentFragment {
  const fragment = doc.createDocumentFragment();
  renderBlocks(blocks, doc, fragment);
  return fragment;
}
