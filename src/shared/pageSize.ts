import type { Orientation, PageSize } from './types';

/** Portrait dimensions in millimetres. */
export const PAGE_SIZES_MM: Record<Exclude<PageSize, 'fit'>, [number, number]> = {
  a3: [297, 420],
  a4: [210, 297],
  a5: [148, 210],
  letter: [215.9, 279.4],
  legal: [215.9, 355.6],
};

const PX_TO_MM = 25.4 / 96;

export interface PageLayout {
  pageWidth: number;
  pageHeight: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Computes the PDF page size (mm) and where to draw an image of the given pixel size. */
export function layoutPage(
  imageWidth: number,
  imageHeight: number,
  pageSize: PageSize,
  orientation: Orientation,
): PageLayout {
  const landscapeImage = imageWidth > imageHeight;

  if (pageSize === 'fit') {
    const width = imageWidth * PX_TO_MM;
    const height = imageHeight * PX_TO_MM;
    return { pageWidth: width, pageHeight: height, x: 0, y: 0, width, height };
  }

  const [shortSide, longSide] = PAGE_SIZES_MM[pageSize];
  const landscape = orientation === 'landscape' || (orientation === 'auto' && landscapeImage);
  const pageWidth = landscape ? longSide : shortSide;
  const pageHeight = landscape ? shortSide : longSide;

  const scale = Math.min(pageWidth / imageWidth, pageHeight / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return {
    pageWidth,
    pageHeight,
    x: (pageWidth - width) / 2,
    y: (pageHeight - height) / 2,
    width,
    height,
  };
}
