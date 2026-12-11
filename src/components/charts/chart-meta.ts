/**
 * What is fixed about each chart before any data arrives: its title and caption, and the height of
 * its plot in px (the svg's viewBox is as wide as its box, so this is also the height it takes on
 * screen). One source for the charts and for the loading state, which draws the real texts and
 * leaves a plot slot of the same height.
 */
export const CHART_META = {
  cfd: {
    title: 'Flujo acumulado',
    caption: 'Tarjetas en cada columna, día a día. Bandas anchas son cuellos de botella.',
    plotHeight: 300,
  },
  throughput: {
    title: 'Rendimiento semanal',
    caption: 'Tarjetas terminadas cada semana, de lunes a domingo.',
    plotHeight: 260,
  },
  cycle: {
    title: 'Tiempo de ciclo',
    caption: 'Días que tardó cada tarjeta completada; las líneas marcan los percentiles 50, 85 y 95.',
    plotHeight: 300,
  },
  aging: {
    title: 'Antigüedad del trabajo en curso',
    caption: 'Días que lleva cada tarjeta abierta, por columna. Las bloqueadas se marcan con un rombo.',
    plotHeight: 300,
  },
} as const;
