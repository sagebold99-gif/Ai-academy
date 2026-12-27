#!/usr/bin/env bash
# Sourced by apply-migrations.sh and the db-migrate workflows. Cleans a pasted database address in DATABASE_URL:
# drops spaces and line breaks around it, a leading "psql", a leading NAME= (as in an .env line) and surrounding quotes.
# db_url_problem prints a plain reason when the result still is not a usable postgresql:// address, and nothing if it is.
# Neither prints any part of the address.
db_url_clean() {
  local u="$1"
  u="${u//$'\r'/}"
  u="${u#"${u%%[![:space:]]*}"}"; u="${u%"${u##*[![:space:]]}"}"
  case "$u" in psql\ *) u="${u#psql }"; u="${u#"${u%%[![:space:]]*}"}" ;; esac
  case "$u" in postgres*) ;; [A-Za-z_]*=*) u="${u#*=}" ;; esac
  u="${u#\"}"; u="${u%\"}"; u="${u#\'}"; u="${u%\'}"
  printf '%s' "$u"
}
db_url_problem() {
  local u="$1"
  case "$u" in
    "") echo "it is empty" ;;
    *"[YOUR-PASSWORD]"*|*"[YOUR_PASSWORD]"*) echo "it still holds the [YOUR-PASSWORD] placeholder: put the database password in its place, brackets included" ;;
    postgres://*@*|postgresql://*@*) ;;
    postgres://*|postgresql://*) echo "it has no user and password before an @" ;;
    http*) echo "it is a web address (https://...), not the database address from Supabase > Connect" ;;
    sb_*|ey*) echo "it looks like an API key, not the database address from Supabase > Connect" ;;
    *) echo "it does not start with postgresql://" ;;
  esac
}
