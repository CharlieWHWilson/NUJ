import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import Mission from "./Mission";

describe("Mission", () => {
  it("explains how NUJ works and links to its next steps", () => {
    render(<MemoryRouter><Mission /></MemoryRouter>);

    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "NUJ home" })).toHaveTextContent("NUJ");
    expect(screen.queryByRole("img", { name: "NUJ" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Stay connected with your mates." })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "How NUJ works" })).toBeInTheDocument();
    const checkInRow = screen.getByText("Check in", { selector: "strong" }).closest(".mission-rhythm-row");
    const nujRow = screen.getByText("Send a NUJ", { selector: "strong" }).closest(".mission-rhythm-row");
    expect(checkInRow).toHaveTextContent("👍");
    expect(screen.getByText("See who's around", { selector: "strong" }).closest(".mission-rhythm-row")).toHaveTextContent("👋");
    expect(nujRow).toHaveTextContent("👉");
    expect(nujRow?.querySelector("svg")).toBeNull();
    const downloads = screen.getAllByRole("link", { name: /Download on the App Store|Get NUJ for iPhone/ });
    expect(downloads).toHaveLength(5);
    for (const link of downloads) {
      expect(link).toHaveAttribute("href", "https://apps.apple.com/gb/app/nuj-social/id6789114237");
    }
    const signups = screen.getAllByRole("link", { name: /create an account online/i });
    expect(signups).toHaveLength(1);
    for (const link of signups) {
      expect(link).toHaveAttribute("href", "/auth?mode=register");
    }
    expect(screen.getByText("No messages to write. No conversations to keep up with. Just a simple way to stay on each other's radar.")).toBeInTheDocument();
    expect(screen.getByText("They'll receive a push notification if they've enabled notifications, letting them know you're still there.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Stay connected between meet-ups." })).toBeInTheDocument();
    expect(screen.getByText("NUJ isn't the friendship. It's the reminder that the friendship is still there.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Enquire about becoming a venue partner" })).toHaveAttribute("href", "mailto:charlie@nuj.social");
    expect(screen.getByRole("link", { name: "charlie@nuj.social" })).toHaveAttribute("href", "mailto:charlie@nuj.social");
    expect(screen.getByText("Push notifications, including notifications when someone sends you a NUJ, are available through the iPhone app when notifications are enabled.")).toBeInTheDocument();
    expect(screen.queryByText(/Groups and venues can try NUJ and share what helps/)).not.toBeInTheDocument();
    expect(screen.getByText(/NUJ is not a mental health service/)).toBeInTheDocument();
    expect(screen.queryByRole("banner", { name: "App header" })).not.toBeInTheDocument();
  });

  it("separates the proposition and next steps for mates, community groups and businesses", () => {
    render(<MemoryRouter><Mission /></MemoryRouter>);

    const navigation = screen.getByRole("navigation", { name: "Find what NUJ offers you" });
    expect(within(navigation).getByRole("link", { name: "For groups of mates" })).toHaveAttribute("href", "#mates");
    expect(within(navigation).getByRole("link", { name: "For community and support groups" })).toHaveAttribute("href", "#community-groups");
    expect(within(navigation).getByRole("link", { name: "For businesses and venues" })).toHaveAttribute("href", "#businesses");

    const mates = screen.getByRole("region", { name: "Groups of mates" });
    expect(within(mates).getByRole("heading", { level: 3, name: "Groups of mates" }).nextElementSibling).toHaveTextContent("Old mates, team mates, school mates, holiday mates or any group of people who want to keep in touch.");
    expect(within(mates).getByText("Stay connected without the group-chat conversation.")).toBeInTheDocument();
    expect(mates).toHaveAttribute("id", "mates");
    expect(within(mates).getByText("Old mates, team mates, school mates, holiday mates or any group of people who want to keep in touch.")).toBeInTheDocument();
    expect(within(mates).getByText(/Just a way to stay connected between the times you see each other/)).toBeInTheDocument();
    expect(within(mates).getByRole("link", { name: "Get NUJ for iPhone" })).toHaveAttribute("href", "https://apps.apple.com/gb/app/nuj-social/id6789114237");

    const groups = screen.getByRole("region", { name: "Community and support groups" });
    expect(within(groups).getByRole("heading", { level: 3 }).nextElementSibling).toHaveTextContent("If you organise or host a regular group, NUJ gives members a way to stay connected beyond the times you bring everyone together.");
    expect(within(groups).getByText("Keep your group connected between meet-ups.")).toBeInTheDocument();
    expect(groups).toHaveAttribute("id", "community-groups");
    expect(within(groups).getByText(/If you organise or host a regular group/)).toBeInTheDocument();
    expect(within(groups).getByText(/Invite members to a shared NUJ group/)).toBeInTheDocument();
    expect(within(groups).queryByText(/safeguarding/)).not.toBeInTheDocument();
    expect(within(groups).getByRole("link", { name: "Get NUJ for iPhone" })).toHaveAttribute("href", "https://apps.apple.com/gb/app/nuj-social/id6789114237");

    const businesses = screen.getByRole("region", { name: "Businesses and venues" });
    expect(within(businesses).getByRole("heading", { level: 3 }).nextElementSibling).toHaveTextContent("Venues where groups of mates can meet.");
    expect(within(businesses).getByText("Give groups of mates a reason to meet at your venue.")).toBeInTheDocument();
    expect(businesses).toHaveAttribute("id", "businesses");
    expect(within(businesses).getByText(/Let local groups know about events at your venue/)).toBeInTheDocument();
    expect(within(businesses).queryByText(/Venues can take part in a trial|Venue offers are not live yet/)).not.toBeInTheDocument();
    expect(within(businesses).getByRole("link", { name: "Enquire about becoming a venue partner" })).toHaveAttribute("href", "mailto:charlie@nuj.social");
    expect(screen.queryByText(/^0[123]( \/|$)/)).not.toBeInTheDocument();
  });

  it("sets a page title and restores it when leaving", () => {
    document.title = "NUJ";
    const { unmount } = render(<MemoryRouter><Mission /></MemoryRouter>);
    expect(document.title).toBe("About NUJ");
    unmount();
    expect(document.title).toBe("NUJ");
  });
});
