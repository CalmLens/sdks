// Pure list and grid windowing math for virtualizing large Chat logs and MediaPicker grids.
// Zero DOM dependencies so it stays safe for SSR and pure unit tests.

export interface VirtualWindowInput {
  readonly totalCount: number;
  readonly itemSize: number;
  readonly viewportSize: number;
  readonly scrollOffset: number;
  readonly overscan?: number;
  readonly threshold?: number;
}

export interface VirtualGridInput {
  readonly totalCount: number;
  readonly columns: number;
  readonly rowSize: number;
  readonly viewportSize: number;
  readonly scrollOffset: number;
  readonly overscan?: number;
  readonly threshold?: number;
}

export interface VirtualWindowRange {
  readonly start: number;
  readonly end: number;
  readonly paddingStart: number;
  readonly paddingEnd: number;
  readonly virtualized: boolean;
}

/**
 * Computes the visible `[start, end)` slice and spacer heights for a vertical list.
 * Returns the full range with `virtualized: false` when below `threshold` or without a viewport.
 */
export const computeVirtualRange = ({
  totalCount,
  itemSize,
  viewportSize,
  scrollOffset,
  overscan = 6,
  threshold = 60,
}: VirtualWindowInput): VirtualWindowRange => {
  if (totalCount <= 0 || itemSize <= 0 || viewportSize <= 0 || totalCount <= threshold) {
    return {
      start: 0,
      end: Math.max(0, totalCount),
      paddingStart: 0,
      paddingEnd: 0,
      virtualized: false,
    };
  }
  const offset = Math.max(0, scrollOffset);
  const firstVisible = Math.floor(offset / itemSize);
  const visibleCount = Math.ceil(viewportSize / itemSize);
  const start = Math.max(0, Math.min(totalCount, firstVisible - overscan));
  const end = Math.max(start, Math.min(totalCount, firstVisible + visibleCount + overscan));
  return {
    start,
    end,
    paddingStart: start * itemSize,
    paddingEnd: Math.max(0, (totalCount - end) * itemSize),
    virtualized: true,
  };
};

/**
 * Computes the visible `[start, end)` item slice and spacer heights for a multi-column grid.
 * Always aligns `start` and `end` to full row boundaries so CSS grid placement never shifts.
 */
export const computeVirtualGridRange = ({
  totalCount,
  columns,
  rowSize,
  viewportSize,
  scrollOffset,
  overscan = 3,
  threshold = 80,
}: VirtualGridInput): VirtualWindowRange => {
  const cols = Math.max(1, Math.floor(columns));
  if (totalCount <= 0 || rowSize <= 0 || viewportSize <= 0 || totalCount <= threshold) {
    return {
      start: 0,
      end: Math.max(0, totalCount),
      paddingStart: 0,
      paddingEnd: 0,
      virtualized: false,
    };
  }
  const totalRows = Math.ceil(totalCount / cols);
  const offset = Math.max(0, scrollOffset);
  const firstRow = Math.floor(offset / rowSize);
  const visibleRows = Math.ceil(viewportSize / rowSize);
  const startRow = Math.max(0, Math.min(totalRows, firstRow - overscan));
  const endRow = Math.max(startRow, Math.min(totalRows, firstRow + visibleRows + overscan));
  return {
    start: startRow * cols,
    end: Math.min(totalCount, endRow * cols),
    paddingStart: startRow * rowSize,
    paddingEnd: Math.max(0, (totalRows - endRow) * rowSize),
    virtualized: true,
  };
};
