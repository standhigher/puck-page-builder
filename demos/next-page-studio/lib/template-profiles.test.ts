import { describe, expect, it } from "vitest";
import { templateProfile, templateProfiles } from "./template-profiles";

describe("Studio template gallery", () => {
  it("lists the split Ready-to-go template next to the original", () => {
    expect(templateProfiles.map((profile) => profile.id)).toEqual([
      "besttrack.ready-to-go",
      "besttrack.ready-to-go-split",
      "besttrack.branded",
      "besttrack.sales"
    ]);
    expect(templateProfile("besttrack.ready-to-go-split")).toMatchObject({
      id: "besttrack.ready-to-go-split",
      summary: "与 Ready-to-go 相同，查询区同时铺开 Tracking Number 和 Order Number。",
      allowedBlockTypes: [
        "besttrack.ready-to-go.query",
        "besttrack.ready-to-go.progress",
        "besttrack.ready-to-go.delivery",
        "besttrack.ready-to-go.recommendations"
      ]
    });
  });
});
