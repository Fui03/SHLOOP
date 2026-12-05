'use client';
import { use } from 'react';
import { ProductDetail } from '../ProductDetail';

/** /products/B01: one product or bundle in full. */
export default function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <ProductDetail id={decodeURIComponent(id)} />;
}
