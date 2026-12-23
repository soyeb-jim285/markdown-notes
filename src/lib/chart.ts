export class ChartError extends Error {}

export const CHART_TYPES = ['line', 'bar', 'area', 'pie', 'scatter'] as const
export type ChartType = (typeof CHART_TYPES)[number]
export type Chart = {
  type: ChartType
  title?: string
  xLabel?: string
  yLabel?: string
  stacked: boolean
  /** First column. Numbers for scatter, names for everything else. */
  labels: string[]
  series: { name: string; values: (number | null)[] }[]
}

const MAX = { rows: 1000, series: 8 }

export function parseCsvLine(line: string): string[] {
  const cells: string[] = []
  // A cell is "quoted, with "" for a quote" or everything up to the next comma.
  for (const m of line.matchAll(/(?:^|,)\s*(?:"((?:[^"]|"")*)"\s*(?=,|$)|([^,]*))/g)) cells.push(m[1]?.replaceAll('""', '"') ?? m[2].trim())
  return cells
}

/** Settings as `key: value` lines, then CSV with a header row. See README for the format. */
export function parseChart(source: string): Chart {
  const chart: Chart = { type: 'line', stacked: false, labels: [], series: [] }
  const rows: { cells: string[]; line: number }[] = []
  source.split('\n').forEach((raw, i) => {
    const line = raw.trim()
    if (!line || line.startsWith('#') || line === '---') return
    const setting = rows.length === 0 && line.match(/^(type|title|xlabel|ylabel|stacked)\s*:\s*(.*)$/i)
    if (!setting) return void rows.push({ cells: parseCsvLine(line), line: i + 1 })
    const [key, value] = [setting[1].toLowerCase(), setting[2]]
    if (key === 'title') chart.title = value
    else if (key === 'xlabel') chart.xLabel = value
    else if (key === 'ylabel') chart.yLabel = value
    else if (key === 'stacked') chart.stacked = value === 'true' || value === 'yes'
    else if ((CHART_TYPES as readonly string[]).includes(value.toLowerCase())) chart.type = value.toLowerCase() as ChartType
    else throw new ChartError(`Line ${i + 1}: “${value}” is not a chart type. Use ${CHART_TYPES.join(', ')}.`)
  })
  const [header, ...data] = rows
  if (!header || !data.length) throw new ChartError('Add a header row and at least one row of data, such as:\nMonth, Sales\nJan, 12')
  if (header.cells.length < 2) throw new ChartError(`Line ${header.line}: the header needs at least two columns, separated by commas.`)
  if (header.cells.length > MAX.series + 1) throw new ChartError(`A chart can have up to ${MAX.series} data columns.`)
  if (data.length > MAX.rows) throw new ChartError(`A chart can have up to ${MAX.rows} rows.`)
  chart.series = header.cells.slice(1).map((name) => ({ name, values: [] }))
  for (const { cells, line } of data) {
    if (cells.length > header.cells.length) throw new ChartError(`Line ${line}: there are ${cells.length} columns, but the header has ${header.cells.length}.`)
    if (chart.type === 'scatter' && !Number.isFinite(Number(cells[0] || NaN))) throw new ChartError(`Line ${line}: a scatter chart needs a number in the first column, not “${cells[0]}”.`)
    chart.labels.push(cells[0])
    chart.series.forEach((s, i) => {
      const cell = cells[i + 1] ?? ''
      const n = Number(cell)
      if (cell && !Number.isFinite(n)) throw new ChartError(`Line ${line}: “${cell}” is not a number. Write thousands without a comma.`)
      s.values.push(cell ? n : null)
    })
  }
  if (chart.type === 'pie') {
    const values = chart.series[0].values
    if (values.some((v) => (v ?? 0) < 0) || !values.some((v) => v)) throw new ChartError('A pie chart needs values above zero.')
  }
  return chart
}
