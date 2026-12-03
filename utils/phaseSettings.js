export const DEFAULT_PHASE_COLORS = ['#C86D80', '#9A79DA', '#7FAF63', '#D4B14C'];

export const normalizePhaseSettings = value => {
  const source = value && typeof value === 'object' ? value : {};
  const colors = Array.isArray(source.phaseColors) ? source.phaseColors : [];
  return {
    // Existing accounts and missing/invalid values must never opt in implicitly.
    phasesEnabled: source.phasesEnabled === true,
    phaseColors: DEFAULT_PHASE_COLORS.map((fallback, index) => {
      const color = colors[index];
      if (typeof color !== 'string' || !/^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(color)) return fallback;
      return (color.length === 4 ? `#${[...color.slice(1)].map(char => char + char).join('')}` : color).toUpperCase();
    }),
  };
};
