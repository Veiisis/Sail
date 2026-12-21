package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	pluginv1 "github.com/Silo-Server/silo-plugin-sdk/pkg/pluginproto/silo/plugin/v1"
	"github.com/Silo-Server/silo-plugin-sdk/pkg/pluginsdk/httproute"
	"google.golang.org/protobuf/types/known/structpb"
)

type fakeStore struct{ raw []byte }

func (f *fakeStore) ReadInstanceState(context.Context, string) ([]byte, bool, error) {
	return f.raw, len(f.raw) > 0, nil
}
func (f *fakeStore) WriteInstanceState(_ context.Context, _ string, raw []byte) error {
	f.raw = append([]byte(nil), raw...)
	return nil
}
func fixture(t *testing.T, handler http.HandlerFunc) (*server, connection) {
	t.Helper()
	relay := httptest.NewServer(handler)
	t.Cleanup(relay.Close)
	c := connection{URL: relay.URL, Key: "private-server-key", Namespace: "test-install"}
	raw, _ := json.Marshal(c)
	store := &fakeStore{raw}
	s := newServer()
	s.getStore = func() stateStore { return store }
	return s, c
}
func requestFor(t *testing.T, s *server, profile, role, method, path string, q map[string]any, body string) *pluginv1.HandleHTTPResponse {
	t.Helper()
	query, _ := structpb.NewStruct(q)
	r := &pluginv1.HandleHTTPRequest{Method: method, Path: path, Headers: map[string]string{"X-Silo-User-Id": "5", "X-Silo-Profile-Id": profile, "X-Silo-User-Role": role, "X-Silo-Profile-Name": "Viewer", "Content-Type": "application/json"}, Query: query, Body: []byte(body)}
	res, e := s.Handle(context.Background(), r)
	if e != nil {
		t.Fatal(e)
	}
	return res
}
func TestIdentityFenceAndRoomAuthorization(t *testing.T) {
	calls := 0
	s, c := fixture(t, func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Header.Get("Authorization") != "Bearer private-server-key" {
			t.Error("relay key not forwarded")
		}
		want := viewerID(connection{Namespace: "test-install"}, httproute.Viewer{UserID: 5, ProfileID: "alpha"})
		if r.Header.Get("X-WatchChat-User") != want {
			t.Error("incorrect viewer")
		}
		if r.URL.Path != "/v1/rooms/123/messages" {
			t.Error("unexpected endpoint", r.URL.Path)
		}
		w.WriteHeader(403)
		w.Write([]byte(`{"Error":"private"}`))
	})
	id := viewerID(c, httproute.Viewer{UserID: 5, ProfileID: "alpha"})
	if id == viewerID(c, httproute.Viewer{UserID: 5, ProfileID: "beta"}) || id == viewerID(c, httproute.Viewer{UserID: 6, ProfileID: "alpha"}) {
		t.Fatal("identity collision")
	}
	q := map[string]any{"viewer": id, "room": "123"}
	if res := requestFor(t, s, "beta", "user", "GET", "/api/messages", q, ""); res.StatusCode != 409 || calls != 0 {
		t.Fatalf("old profile not fenced: %d calls=%d", res.StatusCode, calls)
	}
	if res := requestFor(t, s, "", "user", "GET", "/api/messages", q, ""); res.StatusCode != 403 || calls != 0 {
		t.Fatal("profileless request forwarded")
	}
	if res := requestFor(t, s, "alpha", "user", "GET", "/api/messages", q, ""); res.StatusCode != 403 || calls != 1 {
		t.Fatal("denial not propagated")
	}
}
func TestSendDerivesIdentityAndName(t *testing.T) {
	s, c := fixture(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.URL.Path != "/v1/rooms/123/messages" {
			t.Error("unexpected send route")
		}
		var b map[string]string
		if json.NewDecoder(r.Body).Decode(&b) != nil || b["Username"] != "Viewer" || b["Text"] != "hello" {
			t.Error("invalid message", b)
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"Id":"888"}`))
	})
	id := viewerID(c, httproute.Viewer{UserID: 5, ProfileID: "alpha"})
	q := map[string]any{"viewer": id, "room": "123"}
	if res := requestFor(t, s, "alpha", "user", "POST", "/api/send", q, `{"Text":"hello","ClientID":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","Username":"spoof"}`); res.StatusCode != 400 {
		t.Fatal("accepted identity injection")
	}
	if res := requestFor(t, s, "alpha", "user", "POST", "/api/send", q, `{"Text":"hello","ClientID":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}`); res.StatusCode != 200 {
		t.Fatalf("send failed %s", res.Body)
	}
}
func TestAdminAndSecret(t *testing.T) {
	s, c := fixture(t, func(w http.ResponseWriter, r *http.Request) { t.Fatal("unexpected request") })
	if res := requestFor(t, s, "alpha", "user", "GET", "/api/admin/status", nil, ""); res.StatusCode != 403 {
		t.Fatal("viewer gained admin")
	}
	if res := requestFor(t, s, "alpha", "admin", "GET", "/api/admin/status", nil, ""); res.StatusCode != 200 || strings.Contains(string(res.Body), c.Key) {
		t.Fatal("secret leaked")
	}
}
func TestRelayURL(t *testing.T) {
	for _, url := range []string{"https://example.org", "http://192.0.2.1:9100"} {
		if _, e := validRelay(url); e != nil {
			t.Error(url, e)
		}
	}
	for _, url := range []string{"http://example.org", "file:///tmp/secret", "https://user:pass@example.org", "https://example.org/path", "https://example.org?key=secret"} {
		if _, e := validRelay(url); e == nil {
			t.Error("accepted", url)
		}
	}
}
