/*
 * ModuDock Módulos (Windows) — ajudantes de DOM.
 *
 * Sem framework: `h()` cria o elemento, aplica propriedades/atributos e anexa
 * filhos, e `clear()` esvazia um nó para redesenhar.
 */

export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  setProps(node, props)
  append(node, children)
  return node
}

export function setProps(node, props = {}) {
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue

    if (key === 'class') node.className = value
    else if (key === 'text') node.textContent = value
    else if (key === 'dataset') Object.assign(node.dataset, value)
    else if (key.startsWith('on') && typeof value === 'function')
      node.addEventListener(key.slice(2).toLowerCase(), value)
    else if (key === 'style') node.setAttribute('style', value)
    else if (key === 'value' || key === 'checked' || key === 'disabled' || key === 'hidden' ||
             key === 'title' || key === 'type' || key === 'src' || key === 'alt' ||
             key === 'placeholder' || key === 'href' || key === 'target' || key === 'selected' ||
             key === 'tabIndex')
      node[key] = value
    else if (value === true) node.setAttribute(key, '')
    else node.setAttribute(key, String(value))
  }
  return node
}

export function append(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false || child === '') continue
    node.append(child instanceof Node ? child : document.createTextNode(String(child)))
  }
  return node
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild)
  return node
}

export function replace(node, ...children) {
  clear(node)
  append(node, children)
  return node
}
