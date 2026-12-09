import { AreaSeries, CandlestickSeries, ColorType, HistogramSeries, LineStyle, createChart } from 'lightweight-charts'
import type { AutoscaleInfoProvider, ISeriesApi, UTCTimestamp } from 'lightweight-charts'
import { useEffect, useRef } from 'react'
import type { Candle, Point } from '../shared/model'
import { price } from './format'

export interface ChartLevel { title: string; price: number; color: string }

const stamp = (time: number) => Math.floor(time / 1000) as UTCTimestamp
export function Chart({ candles, points, mode = 'area', label, color = '#ffc075', levels }: {
  candles?: Candle[]; points?: Point[]; mode?: 'area' | 'candles' | 'percent'; label: string; color?: string; levels?: ChartLevel[]
}) {
  const container = useRef<HTMLDivElement>(null)
  const series = useRef<{
    chart: ReturnType<typeof createChart>
    candles?: ISeriesApi<'Candlestick'>
    volume?: ISeriesApi<'Histogram'>
    area?: ISeriesApi<'Area'>
    ready: boolean
  } | null>(null)

  useEffect(() => {
    if (!container.current) return
    const chart = createChart(container.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: '#17181f' }, textColor: '#9295a4', fontFamily: 'Inter Variable, sans-serif', fontSize: 11, attributionLogo: true },
      grid: { vertLines: { color: '#22242d' }, horzLines: { color: '#252731' } },
      crosshair: { vertLine: { color: '#666879', style: LineStyle.Dashed, labelBackgroundColor: '#343644' }, horzLine: { color: '#666879', style: LineStyle.Dashed, labelBackgroundColor: '#343644' } },
      timeScale: { borderColor: '#2b2d37', timeVisible: true, secondsVisible: false, rightOffset: 3 },
      rightPriceScale: { borderColor: '#2b2d37', minimumWidth: 67, scaleMargins: { top: 0.12, bottom: mode === 'candles' ? 0.26 : 0.12 } },
      localization: { priceFormatter: (value: number) => mode === 'percent' ? value.toFixed(4) + '%' : price(value, '') },
    })
    const state = { chart, ready: false } as NonNullable<typeof series.current>
    if (mode === 'candles') {
      state.candles = chart.addSeries(CandlestickSeries, {
        upColor: '#58dab0', downColor: '#ff838f', borderVisible: false, wickUpColor: '#58dab0', wickDownColor: '#ff838f',
        priceFormat: { type: 'custom', formatter: (value: number) => price(value, ''), minMove: 0.00000001 },
      })
      state.volume = chart.addSeries(HistogramSeries, { priceScaleId: 'volume', priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false })
      state.volume.priceScale().applyOptions({ scaleMargins: { top: 0.83, bottom: 0 } })
    } else {
      state.area = chart.addSeries(AreaSeries, {
        lineColor: color, lineWidth: 2, topColor: color + '38', bottomColor: color + '02', priceLineVisible: false,
        crosshairMarkerRadius: 4, crosshairMarkerBackgroundColor: color,
        priceFormat: { type: 'custom', formatter: (value: number) => mode === 'percent' ? value.toFixed(4) + '%' : price(value, ''), minMove: 0.00000001 },
      })
    }
    series.current = state
    return () => { series.current = null; chart.remove() }
  }, [color, mode])

  useEffect(() => {
    const state = series.current
    if (!state) return
    if (state.area) {
      const values = points ?? candles?.map(item => ({ time: item.time, value: item.close })) ?? []
      state.area.setData([...new Map(values.map(item => [stamp(item.time), { time: stamp(item.time), value: item.value }])).values()])
    }
    if (candles && state.candles) {
      state.candles.setData(candles.map(({ time, open, high, low, close }) => ({ time: stamp(time), open, high, low, close })))
      state.volume?.setData(candles.map(item => ({ time: stamp(item.time), value: item.volume, color: item.close >= item.open ? '#58dab060' : '#ff838f60' })))
    }
    if (!state.ready && ((points?.length ?? candles?.length ?? 0) > 1)) {
      state.ready = true
      state.chart.timeScale().fitContent()
    }
  }, [candles, points, color, mode])
  useEffect(() => {
    const state = series.current
    if (!state?.candles || !levels) return
    const candleSeries = state.candles
    const autoscaleInfoProvider: AutoscaleInfoProvider = original => {
      const info = original()
      if (!info?.priceRange || !levels.length) return info
      const values = levels.map(level => level.price)
      return { ...info, priceRange: {
        minValue: Math.min(info.priceRange.minValue, ...values),
        maxValue: Math.max(info.priceRange.maxValue, ...values),
      } }
    }
    candleSeries.applyOptions({ autoscaleInfoProvider })
    const lines = levels.map(level => candleSeries.createPriceLine({ ...level, lineStyle: LineStyle.Dashed, lineWidth: 1 }))
    return () => {
      if (series.current !== state) return
      for (const line of lines) candleSeries.removePriceLine(line)
      candleSeries.applyOptions({ autoscaleInfoProvider: null })
    }
  }, [levels, color, mode])
  return <div ref={container} className="chart-canvas" role="img" aria-label={label} />
}
