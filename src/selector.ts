// A Selector names an element by AutomationId, Name and ControlType; this maps it to a WinAppDriver locator.
import { z } from 'zod'

export const selectorShape = {
  id: z.string().min(1).optional().describe('AutomationId (the React Native testID)'),
  name: z.string().min(1).optional().describe('Name (the React Native accessibilityLabel or text)'),
  role: z.string().min(1).optional().describe('ControlType, e.g. Button, Edit, Text'),
}

export const selectorSchema = z.object(selectorShape)

export type Selector = z.infer<typeof selectorSchema>

export type Locator = { using: 'accessibility id' | 'name' | 'xpath'; value: string }

const xpathLiteral = (value: string) => {
  if (!value.includes('"')) {
    return `"${value}"`
  }
  if (!value.includes("'")) {
    return `'${value}'`
  }
  return `concat(${value
    .split('"')
    .map((part) => `"${part}"`)
    .join(`, '"', `)})`
}

export const toLocator = (selector: Selector): Locator => {
  const { id, name, role } = selector
  if (!id && !name && !role) {
    throw new Error(`empty selector ${JSON.stringify(selector)}: give id, name or role`)
  }
  if (id && !name && !role) {
    return { using: 'accessibility id', value: id }
  }
  if (name && !id && !role) {
    return { using: 'name', value: name }
  }
  const conditions = [id && `@AutomationId=${xpathLiteral(id)}`, name && `@Name=${xpathLiteral(name)}`].filter(Boolean)
  return { using: 'xpath', value: `//${role ?? '*'}${conditions.length ? `[${conditions.join(' and ')}]` : ''}` }
}

export const matches = (
  node: { role: string; name: string; automationId: string },
  { id, name, role }: Selector,
): boolean =>
  (id === undefined || node.automationId === id) &&
  (name === undefined || node.name === name) &&
  (role === undefined || node.role === role)
