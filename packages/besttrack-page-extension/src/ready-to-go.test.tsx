import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReadyToGoRecommendationsBlock, ReadyToGoRuntimeProvider } from "./ready-to-go";
import { readyToGoModuleStyle } from "./ready-to-go-module-style";
import { PackageContents } from "./track-page-display";

describe("Ready-to-go configured recommendations", () => {
  it("updates the shop symbol without changing saved product prices and falls back when cleared", () => {
    const products = [{ id: "gid://shopify/Product/1", title: "Travel tote", price: { amount: 1234, currencyCode: "BDT" } }];
    const preview = (currencySymbol?: string) => (
      <ReadyToGoRuntimeProvider currencySymbol={currencySymbol}>
        <ReadyToGoRecommendationsBlock products={products} />
      </ReadyToGoRuntimeProvider>
    );
    const { rerender } = render(preview());
    expect(screen.getByText("BDT 12.34")).toBeInTheDocument();
    rerender(preview("৳"));
    expect(screen.getByText("৳ 12.34")).toBeInTheDocument();
    rerender(preview(" "));
    expect(screen.getByText("BDT 12.34")).toBeInTheDocument();
    expect(products[0]!.price).toEqual({ amount: 1234, currencyCode: "BDT" });
  });

  it("turns a saved Shopify handle into a clickable storefront URL", () => {
    render(<ReadyToGoRecommendationsBlock heading="You may also like..." products={[{
      id: "gid://shopify/Product/1",
      title: "Travel tote",
      handle: "travel-tote"
    }]} />);

    expect(screen.getByRole("link", { name: /Travel tote/ }).getAttribute("href")).toBe(
      `${window.location.origin}/products/travel-tote`
    );
  });
});

describe("Package contents name", () => {
  it.each(["#ffffff", "#000000"])("shows the variant in a smaller gray single line without a tooltip on %s", (backgroundColor) => {
    const variant = "Black / Extra Large / Limited Edition / Winter Collection";
    render(<div style={readyToGoModuleStyle({ backgroundColor }, true)}>
      <PackageContents items={[{ id: "snowboard", title: "Snowboard", description: variant, quantity: 2 }]} />
    </div>);

    const title = screen.getByText("Snowboard", { selector: ".bt-package-name__text" });
    const description = screen.getByText(variant);
    expect(title).toHaveTextContent(/^Snowboard$/);
    expect(title).toHaveStyle({ fontSize: "14px" });
    expect(description).toHaveStyle({ color: "#64748b", fontSize: "12px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" });
    expect(description).toHaveTextContent(variant);
    expect(description).not.toHaveAttribute("title");
    expect(title.parentElement?.nextElementSibling).toBe(description);
    expect(description.nextElementSibling).toContainElement(screen.getByText("x2"));
    expect(screen.getByRole("tooltip", { hidden: true })).toHaveTextContent(/^Snowboard$/);
  });

  it("removes the description row when the item has no variant", () => {
    const item = { id: "snowboard", title: "Snowboard", quantity: 1 };
    const { rerender } = render(<PackageContents items={[{ ...item, description: "Black / XL" }]} />);
    expect(screen.getByText("Black / XL")).toBeInTheDocument();

    rerender(<PackageContents items={[item]} />);

    const title = screen.getByText("Snowboard", { selector: ".bt-package-name__text" });
    const quantity = screen.getByText("x1");
    expect(screen.queryByText("Black / XL")).not.toBeInTheDocument();
    expect(title.parentElement?.nextElementSibling).toBe(quantity.parentElement);
    expect(screen.getByRole("article").querySelectorAll("p")).toHaveLength(2);
  });

  it("keeps the truncated name and exposes the full name in a hover tooltip", () => {
    const title = "Selling Plans Ski Wax - Special Selling Plans Ski Wax - Special";
    render(<PackageContents items={[{ id: "wax", title, quantity: 1 }]} />);

    expect(screen.getByText(title, { selector: ".bt-package-name__text" })).toBeInTheDocument();
    expect(screen.getByRole("tooltip", { hidden: true })).toHaveTextContent(title);
  });

  it("always shows Reorder next to quantity using the product path", () => {
    render(<PackageContents items={[{
      id: "gid://shopify/Product/1",
      title: "Tote",
      quantity: 1,
      href: "/products/1"
    }]} />);

    const reorder = screen.getByRole("link", { name: "Reorder" });
    expect(reorder).toHaveAttribute("href", `${window.location.origin}/products/1`);
    expect(reorder).toHaveClass("bt-package-reorder");
  });

  it("still shows Reorder when the item has no href", () => {
    render(<PackageContents items={[{ id: "wax", title: "Wax", quantity: 1 }]} />);

    expect(screen.getByRole("link", { name: "Reorder" })).toHaveAttribute("href", "/products/");
  });
});
