import { describe, expect, it } from "vitest";
import { DEFAULT_PROJECT_ID, PROJECT_COLORS, defaultProject, freeProjectColor, projectPaint, type Project, type ProjectId } from "./types";

const project = (id: string, color: string): Project => ({ id: id as ProjectId, name: id, color, createdAt: 0, updatedAt: 0 });

describe("project colours", () => {
  it("the Inbox never looks like a project, even holding a project's stored colour", () => {
    for (const color of PROJECT_COLORS) {
      expect(projectPaint({ ...defaultProject(), color })).not.toBe(projectPaint(project("work", color)));
    }
    expect(defaultProject().id).toBe(DEFAULT_PROJECT_ID);
  });

  it("every palette colour is painted differently", () => {
    expect(new Set(PROJECT_COLORS.map((c) => projectPaint(project("p", c)))).size).toBe(PROJECT_COLORS.length);
  });

  it("a new project takes a colour nobody uses, also after a deletion", () => {
    const projects = [defaultProject(), project("a", PROJECT_COLORS[1]), project("b", PROJECT_COLORS[2])];
    expect(freeProjectColor(projects)).toBe(PROJECT_COLORS[0]);
    expect(freeProjectColor([...projects, project("c", PROJECT_COLORS[0])])).toBe(PROJECT_COLORS[3]);
  });
});
