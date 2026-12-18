import { fireEvent, render, screen, within } from "@testing-library/react";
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
    expect(screen.getByRole("link", { name: "Setup guide" })).toHaveAttribute("href", "/setup");
    expect(screen.getByRole("link", { name: "Read the setup guide" })).toHaveAttribute("href", "/setup");
    const checkInButton = screen.getByRole("button", { name: "More about Check in" });
    const nujButton = screen.getByRole("button", { name: "More about Send a NUJ" });
    const checkInRow = checkInButton.closest(".mission-rhythm-row");
    const nujRow = nujButton.closest(".mission-rhythm-row");
    expect(checkInRow).toHaveTextContent("👍");
    expect(screen.getByRole("button", { name: "More about See who's around" }).closest(".mission-rhythm-row")).toHaveTextContent("👋");
    expect(nujRow).toHaveTextContent("👉");
    expect(nujRow?.querySelector("svg")).toBeNull();
    expect(screen.queryByText("No explanation or conversation needed.")).not.toBeInTheDocument();
    fireEvent.click(checkInButton);
    expect(screen.getByRole("dialog")).toHaveTextContent("Tap once to check in.");
    expect(screen.getByRole("dialog")).toHaveTextContent("No explanation or conversation needed.");
    fireEvent.click(checkInButton);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(nujButton);
    expect(screen.getByRole("dialog")).toHaveTextContent("They'll receive a push notification if they've enabled notifications");
    fireEvent.click(nujButton);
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
    expect(screen.getByRole("heading", { name: "Stay connected between meet-ups." })).toBeInTheDocument();
    expect(screen.getByText("NUJ isn't the friendship. It's the reminder that the friendship is still there.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Become a venue partner" })).toHaveAttribute("href", "mailto:charlie@nuj.social");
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
    const matesLink = within(mates).getByRole("link", { name: "Get NUJ for iPhone" });
    expect(matesLink).toHaveAttribute("href", "https://apps.apple.com/gb/app/nuj-social/id6789114237");
    expect(matesLink.parentElement).toBe(mates.querySelector(":scope > div:first-child"));
    expect(matesLink.previousElementSibling).toHaveTextContent("Old mates, team mates, school mates, holiday mates or any group of people who want to keep in touch.");

    const groups = screen.getByRole("region", { name: "Community and support groups" });
    expect(within(groups).getByRole("heading", { level: 3 }).nextElementSibling).toHaveTextContent(/If you organise or host a regular group/);
    expect(within(groups).getByText("Keep your group connected between meet-ups.")).toBeInTheDocument();
    expect(groups).toHaveAttribute("id", "community-groups");
    expect(within(groups).getByText(/If you organise or host a regular group/)).toBeInTheDocument();
    expect(within(groups).getByText(/Invite members to a shared NUJ group/)).toBeInTheDocument();
    expect(within(groups).queryByText(/safeguarding/)).not.toBeInTheDocument();
    const groupsLink = within(groups).getByRole("link", { name: "Get NUJ for iPhone" });
    expect(groupsLink).toHaveAttribute("href", "https://apps.apple.com/gb/app/nuj-social/id6789114237");
    expect(groupsLink.parentElement).toBe(groups.querySelector(":scope > div:first-child"));
    expect(groupsLink.previousElementSibling).toHaveTextContent(/If you organise or host a regular group/);

    const businesses = screen.getByRole("region", { name: "Businesses and venues" });
    expect(within(businesses).getByRole("heading", { level: 3 }).nextElementSibling).toHaveTextContent("Venues where groups of mates can meet.");
    expect(within(businesses).getByText("Give groups a reason to meet at yours")).toBeInTheDocument();
    expect(within(businesses).queryByText(/As a venue partner, you can give groups/)).not.toBeInTheDocument();
    expect(businesses).toHaveAttribute("id", "businesses");
    expect(within(businesses).getByText(/Let local groups know about events at your venue/)).toBeInTheDocument();
    expect(within(businesses).getByText(/NUJ helps people stay connected.*Give groups a reason to visit by offering something/)).toBeInTheDocument();
    expect(within(businesses).getByText("Promote What's happening")).toBeInTheDocument();
    expect(within(businesses).getByText("If you're a place where people meet, NUJ can help bring more people to you.")).toBeInTheDocument();
    expect(within(businesses).queryByText(/Venues can take part in a trial|Venue offers are not live yet/)).not.toBeInTheDocument();
    const partnerLink = within(businesses).getByRole("link", { name: "Become a venue partner" });
    expect(partnerLink).toHaveAttribute("href", "mailto:charlie@nuj.social");
    expect(partnerLink.parentElement).toBe(businesses.querySelector(":scope > div:first-child"));
    expect(partnerLink.previousElementSibling).toHaveTextContent("Venues where groups of mates can meet.");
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
