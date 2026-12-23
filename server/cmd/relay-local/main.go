// Command relay-local runs an isolated loopback demo. It has no production
// authentication, provider credentials or access to the host's real workspace.
package main

import (
	"context"
	"crypto/rand"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"codename/server/relay"
)

func main() {
	port := flag.Int("port", 4299, "loopback port")
	dir := flag.String("data", "relay-data.local", "private Relay database directory")
	assets := flag.String("assets", "../dist", "dashboard built with VITE_RELAY_WORKSPACE=local")
	extraMember := flag.String("extra-member", "", "optional additional active workspace member ID without a demo login")
	flag.Parse()
	if *port < 1 || *port > 65535 {
		log.Fatal("invalid port")
	}
	host := "127.0.0.1:" + strconv.Itoa(*port)
	origin := "http://" + host
	if _, err := os.Stat(filepath.Join(*assets, "dashboard.html")); err != nil {
		log.Fatal("build the connected dashboard first")
	}
	// Only expose the dashboard bundle, never the database or repository root.
	store, err := relay.Open(*dir, 4)
	if err != nil {
		log.Fatal(err)
	}
	defer store.Close()
	profiles := map[string]string{"ops": rand.Text(), "admin": rand.Text(), "finance": rand.Text()}
	cookie := "relay-demo-" + strconv.Itoa(*port)
	handler, err := relay.New(relay.Config{
		Origin: origin, Store: store,
		Session: func(r *http.Request) (relay.Session, bool) {
			c, err := r.Cookie(cookie)
			if err == nil {
				for id, key := range profiles {
					if c.Value == key {
						return relay.Session{WorkspaceID: "local", UserID: id, LoginID: key}, true
					}
				}
			}
			return relay.Session{}, false
		},
		Active: func(_ context.Context, m relay.Member) bool {
			return m.WorkspaceID == "local" && (profiles[m.UserID] != "" || *extraMember != "" && m.UserID == *extraMember)
		},
	})
	if err != nil {
		log.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.Handle(relay.Prefix, handler)
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		fmt.Fprint(w, `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Local Relay demo</title>
  <h1>Local Relay demo</h1><p>Choose a demo member. Use separate browser profiles to chat.</p>
  <form method="post" action="/demo"><button name="user" value="ops">Alex Morgan</button>
  <button name="user" value="admin">Kevin McCarthy</button><button name="user" value="finance">Kyle McCarthy</button></form>`)
	})
	mux.HandleFunc("POST /demo", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Origin") != origin {
			w.WriteHeader(403)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 1024)
		id := r.PostFormValue("user")
		if profiles[id] == "" {
			w.WriteHeader(403)
			return
		}
		http.SetCookie(w, &http.Cookie{Name: cookie, Value: profiles[id], Path: relay.Prefix, HttpOnly: true, SameSite: http.SameSiteStrictMode})
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		fmt.Fprintf(w, `<!doctype html><script>sessionStorage.setItem('forgeworks.session.user.v1',%q);location.replace('/codename/dashboard.html#relay')</script>`, id)
	})
	mux.Handle("GET /codename/assets/", http.StripPrefix("/codename/", http.FileServer(http.Dir(*assets))))
	for _, name := range []string{"dashboard.html", "index.html", "mark.svg"} {
		mux.HandleFunc("GET /codename/"+name, func(w http.ResponseWriter, r *http.Request) { http.ServeFile(w, r, filepath.Join(*assets, name)) })
	}
	srv := &http.Server{Addr: host, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 75 * time.Second, IdleTimeout: 90 * time.Second,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Host != host {
				w.WriteHeader(403)
				return
			}
			w.Header().Set("X-Frame-Options", "DENY")
			mux.ServeHTTP(w, r)
		})}
	log.Print("Local demo only at ", origin)
	if err := srv.ListenAndServe(); err != nil {
		log.Print(err)
	}
}
