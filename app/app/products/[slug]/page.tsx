import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReviewExperiment } from "@/components/Experiment";
import { ProductPage } from "@/components/ProductPage";
import { PRODUCTS, getProduct } from "@/lib/products";

export const dynamicParams = false;

export function generateStaticParams() {
  return PRODUCTS.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const product = getProduct(slug);
  if (!product) return {};
  return { title: product.name, description: `${product.tagline} ${product.features.slice(0, 2).join(". ")}.` };
}

export default async function ProductRoute({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!getProduct(slug)) notFound();
  // <ReviewExperiment> evaluates `review_summary_label` and records the exposure on EVERY product page.
  // /products/halo-anc is the canonical page for experiment 1.
  return (
    <ReviewExperiment>
      <ProductPage key={slug} slug={slug} />
    </ReviewExperiment>
  );
}
