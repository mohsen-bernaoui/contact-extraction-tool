import argparse
import sys

from .extract import extract, write_csv


def main(argv=None):
    parser = argparse.ArgumentParser(
        prog="contacts", description="Collect the email addresses in PDF, Excel, CSV, JSON and text files."
    )
    parser.add_argument("paths", nargs="+", help="files or folders")
    parser.add_argument("-o", "--output", default="contacts.csv", help="CSV to write, or - for the screen")
    parser.add_argument("--exclude-domain", action="append", default=[], help="leave a domain out (repeatable)")
    args = parser.parse_args(argv)

    contacts, failed = extract(args.paths, args.exclude_domain)
    for path, reason in failed:
        print(f"skipped {path}: {reason}", file=sys.stderr)
    if args.output == "-":
        write_csv(contacts, sys.stdout)
    else:
        with open(args.output, "w", encoding="utf-8", newline="") as stream:
            write_csv(contacts, stream)
    print(f"{len(contacts)} addresses", file=sys.stderr)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
