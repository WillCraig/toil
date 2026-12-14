---
job: release-notes
description: Draft release notes from the merged pull requests since a tag or a date, grouped by type with each line citing its pull request, and publish them only on a yes. Use for "write the release notes" or "what changed since the last release".
role: any
needs: {"any": ["github", "bitbucket", "ado"], "optional": ["confluence", "git"]}
inputs: [{"name": "release", "toilProject": false}, {"name": "repository", "toilProject": true}, {"name": "connection", "toilProject": true}]
writes: ["confluence page create", "confluence page update"]
loop: none
verification: unit
---

# Release notes

Rules every page shares: `workflows/README.md`. The result is a Markdown file in
the workspace holding what merged since the last release, grouped by type, and,
only on the person's yes, a Confluence page carrying it. Every line cites the pull
request or commit it came from, and what was not read is reported as unchecked,
never filled in from a title's promise. The repository and connection come from
the toil project that applies (`toil projects context`); do not ask for what it
already supplies.

## Steps

1. **Name the release and its base.** Ask the person for the release name or
   version and where the window starts: the last tag, its date, or a date they
   name. A tag's date comes from the checkout with your own git (`git log -1
   --format=%cI <tag>`), because toil's `git log` reads a window, not a tag.
   Say which base you used; the window is that instant to now. With no base and
   no tag to take one from, stop and ask: a window guessed from old pull
   requests is not the release.

2. **Read the merged pull requests in the window,** on the one host the call
   resolves to. The state that means merged differs by host:

   | Host | Read |
   |------|------|
   | GitHub | `toil github pr list --state closed --updated-since <base-date> --limit 200` |
   | Bitbucket | `toil bitbucket pr list --state MERGED --updated-since <base-date> --limit 200` |
   | Azure DevOps | `toil ado pr list --state completed --updated-since <base-date> --limit 200` |

   GitHub's `closed` holds the unmerged too: keep only the ones with `merged`
   true (their `merged_at` sits in the window `--updated-since` asked for), and
   count the closed-but-unmerged as left out, by number. A host with no
   connection reads nothing: say so, and take step 3 as the only source rather
   than borrow another host's list. A list pages: pass `meta.page.nextCursor`
   back as `--cursor` with the same `--limit` until it is `null`, or say the
   notes are partial and name the page you stopped at.

3. **Fill in what merged without a pull request.** Where the host read is
   missing, or the person asks for the commits as well, read the local history:

   ```bash
   toil git log --count 200 --since <base-date>
   ```

   Commits are not pull requests. List direct commits in their own group at the
   end, cite the commit hash, and give them no pull request link. A commit whose
   subject names a pull request already read is the same change twice: say so
   and list it once, under the pull request. Never invent a link for either.

4. **Draft the notes.** Write one Markdown file in the workspace with your own
   file tools, headed by the release name and the window it covers. Group the
   entries by type, breaking changes first, then the person's types if they
   named any, else the groups the titles and labels support (features, fixes,
   chores). The grouping is your reading: say so in the report, and put an entry
   you cannot place under Other rather than guess its kind. Each entry is the
   change in the words its pull request or commit carries, then its citation:
   the pull request the read returned (number and link where it gave one), or
   the commit hash. Where a title alone does not say what shipped, read that
   pull request (`toil <host> pr get <id>`) before writing its line. Count the
   entries per group from the file you wrote, not from memory.

5. **Show the draft, then ask.** The person sees the file (or its text), the
   window and base you used, the count per group, what was left out (closed but
   unmerged, commits folded into their pull request, a page not read), and where
   the notes would go. Nothing is published yet.

6. **Publish on a yes** (or when the request already said to publish), and only
   where the person named: a Confluence space for a new page, or an existing
   page to update. Read the page first when updating
   (`toil confluence page get <id>`) and confirm its title is the release's
   notes page before overwriting it. Each is a write on a connection with
   `writes` on, with `--allow-write`:

   | The connection's deployment | Create | Update |
   |------|--------|--------|
   | Data Center (the default) | `toil confluence page create --space <key> --title "<release name>" --body-file <notes-file> --markdown --allow-write` | `toil confluence page update <id> --body-file <notes-file> --markdown --allow-write` |
   | Cloud | convert first (below), then `toil confluence page create --space <key> --title "<release name>" --body-file <converted-file> --allow-write` | convert first, then `toil confluence page update <id> --body-file <converted-file> --allow-write` |

   Cloud takes storage format, not Markdown: convert with
   `toil util md --input-file <notes-file> --to storage --select output`, save
   what it prints to a file with your own tools, and send that file. Read
   `losses` in its result and tell the person what did not survive the
   conversion. With no Confluence connection, the file handed to the person is
   the deliverable: say so, and publish nothing anywhere else.

## Done when

The person has the draft with its window, groups and citations, every count in
the report matches the file, and the notes are published only where they said
yes (or not published, with the file named instead).

## Report

1. The release and its window: the base used and where it came from (a tag's
   date, a leading pull request, or a date the person named).
2. The groups with their counts, each entry's citation, and direct commits
   listed apart from pull requests, with duplicates folded in named.
3. The commands you read from, and what each could not cover: a host with no
   connection, a page not read, closed-but-unmerged pull requests left out.
4. What the conversion lost, if you published to a Cloud page.
5. Where the notes went: the created or updated page, or the file's path when
   nothing was published.

## Never

- Publish, create or update a page without the person's yes, or turn on
  `writes` to do it.
- Count a closed-but-unmerged pull request, or a commit with no read behind
  it, as merged work, or invent a pull request, link or count.
- Present your grouping, or a line written from a title alone, as observed:
  cite the read behind every entry.
- Overwrite a page whose title is not the release's notes page, or send the
  notes to any other service.
