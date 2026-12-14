// Turns WinAppDriver page source XML into a compact tree of the elements an agent can name or target.
import { XMLParser } from 'fast-xml-parser'
import { matches, type Selector } from './selector.js'

export type TreeNode = {
  role: string
  name: string
  automationId: string
  bounds: { x: number; y: number; width: number; height: number }
  enabled: boolean
  valueId?: string // RuntimeId of an Edit, which is also its WinAppDriver element id
  value?: string
  children: TreeNode[]
}

type XmlNode = { [tag: string]: XmlNode[] } & { ':@'?: Record<string, string> }

const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '' })

const tagOf = (node: XmlNode) => Object.keys(node).find((key) => key !== ':@' && !key.startsWith('#') && key !== '?xml')

const compact = (node: XmlNode, parentName = ''): TreeNode[] => {
  const tag = tagOf(node)
  if (!tag) {
    return []
  }
  const attrs = node[':@'] ?? {}
  const name = attrs.Name ?? ''
  const automationId = attrs.AutomationId ?? ''
  const children = (node[tag] ?? []).flatMap((child) => compact(child, name || parentName))
  const repeatsParent = name === parentName && !children.length
  if ((!name || repeatsParent) && !automationId) {
    return children
  }
  const bounds = { x: Number(attrs.x), y: Number(attrs.y), width: Number(attrs.width), height: Number(attrs.height) }
  const valueId = tag === 'Edit' ? attrs.RuntimeId : undefined
  return [{ role: tag, name, automationId, bounds, enabled: attrs.IsEnabled !== 'False', valueId, children }]
}

export const parseTree = (xml: string): TreeNode[] => (parser.parse(xml) as XmlNode[]).flatMap((node) => compact(node))

export const findNode = (nodes: TreeNode[], selector: Selector): TreeNode | undefined =>
  nodes.reduce<TreeNode | undefined>(
    (found, node) => found ?? (matches(node, selector) ? node : findNode(node.children, selector)),
    undefined,
  )

const line = ({ role, name, automationId, bounds, enabled, value }: TreeNode) =>
  [
    role,
    name && JSON.stringify(name),
    automationId && `#${automationId}`,
    `(${bounds.x},${bounds.y} ${bounds.width}x${bounds.height})`,
    value && `= ${JSON.stringify(value)}`,
    !enabled && 'disabled',
  ]
    .filter(Boolean)
    .join(' ')

export const formatTree = (nodes: TreeNode[], depth = 0): string =>
  nodes
    .flatMap((node) => ['  '.repeat(depth) + line(node), formatTree(node.children, depth + 1)].filter(Boolean))
    .join('\n')
