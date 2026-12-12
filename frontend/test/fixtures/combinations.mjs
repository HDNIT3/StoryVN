// Preserve nested-loop order, including single-use iterators such as entries().
export function combinations(...dimensions) {
  return dimensions.reduce((rows, dimension) => {
    const values = Array.from(dimension);
    return rows.flatMap(row => values.map(value => [...row, value]));
  }, [[]]);
}
