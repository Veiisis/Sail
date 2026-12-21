package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	_ "embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf16"

	pluginv1 "github.com/Silo-Server/silo-plugin-sdk/pkg/pluginproto/silo/plugin/v1"
	"github.com/Silo-Server/silo-plugin-sdk/pkg/pluginsdk/httproute"
	"github.com/Silo-Server/silo-plugin-sdk/pkg/pluginsdk/runtime"
)

//go:embed manifest.json
var manifest []byte

//go:embed chat.html
var chatHTML []byte

//go:embed setup.html
var setupHTML []byte

//go:embed app.js
var script []byte

//go:embed style.css
var style []byte

type connection struct {
	URL       string
	Key       string
	Namespace string
	Guild     string
	Channel   string
}
type stateStore interface {
	ReadInstanceState(context.Context, string) ([]byte, bool, error)
	WriteInstanceState(context.Context, string, []byte) error
}
type server struct {
	pluginv1.UnimplementedHttpRoutesServer
	getStore func() stateStore
	http     *http.Client
	mu       sync.Mutex
	rates    map[string][]time.Time
}

const stateKey = "relay-connection-v1"
const maxImage = 2 * 1024 * 1024

var snowflake = regexp.MustCompile("^[0-9]{1,20}$")
var clientID = regexp.MustCompile("^[0-9a-fA-F-]{32,36}$")
var codePattern = regexp.MustCompile("^[a-zA-Z0-9-]{6,20}$")

func newServer() *server {
	return &server{getStore: func() stateStore {
		h := runtime.Host()
		if h == nil {
			return nil
		}
		return h
	}, http: &http.Client{Timeout: 18 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}, rates: make(map[string][]time.Time)}
}
func main() {
	s := newServer()
	runtime.ServeManifest(manifest, "0.1.0", runtime.CapabilityServers{HttpRoutes: s})
}

func response(status int, media string, body []byte) *pluginv1.HandleHTTPResponse {
	return &pluginv1.HandleHTTPResponse{StatusCode: int32(status), Headers: map[string]string{"Content-Type": media, "Cache-Control": "private, no-store"}, Body: body}
}
func jsonResponse(status int, body any) *pluginv1.HandleHTTPResponse {
	b, _ := json.Marshal(body)
	return response(status, "application/json", b)
}
func problem(status int, message string) *pluginv1.HandleHTTPResponse {
	return jsonResponse(status, map[string]string{"Error": message})
}
func (s *server) load(ctx context.Context) (connection, error) {
	store := s.getStore()
	if store == nil {
		return connection{}, errors.New("Encrypted Silo plugin storage unavailable")
	}
	raw, ok, err := store.ReadInstanceState(ctx, stateKey)
	if err != nil {
		return connection{}, err
	}
	if !ok {
		return connection{}, nil
	}
	var c connection
	err = json.Unmarshal(raw, &c)
	return c, err
}
func (s *server) save(ctx context.Context, c connection) error {
	store := s.getStore()
	if store == nil {
		return errors.New("storage unavailable")
	}
	b, e := json.Marshal(c)
	if e != nil {
		return e
	}
	return store.WriteInstanceState(ctx, stateKey, b)
}
func namespace() (string, error) {
	var b [32]byte
	_, e := rand.Read(b[:])
	return hex.EncodeToString(b[:]), e
}
func viewerID(c connection, v httproute.Viewer) string {
	sum := sha256.Sum256([]byte(fmt.Sprintf("silo-jellychat:%s:%d:%s", c.Namespace, v.UserID, v.ProfileID)))
	// UUID-compatible 32 hex characters, distinct across Silo accounts and installs.
	return hex.EncodeToString(sum[:16])
}
func viewerName(v httproute.Viewer) string {
	if v.ProfileName != "" {
		return v.ProfileName
	}
	if v.UserName != "" {
		return v.UserName
	}
	return "Silo viewer"
}
func query(req *pluginv1.HandleHTTPRequest, key string) string {
	if q := req.GetQuery(); q != nil {
		return q.GetFields()[key].GetStringValue()
	}
	return ""
}
func parseJSON(req *pluginv1.HandleHTTPRequest, out any) bool {
	ct := strings.ToLower(strings.TrimSpace(strings.Split(httproute.Header(req, "Content-Type"), ";")[0]))
	if ct != "application/json" || len(req.GetBody()) > 3*1024*1024 {
		return false
	}
	dec := json.NewDecoder(bytes.NewReader(req.GetBody()))
	dec.DisallowUnknownFields()
	if dec.Decode(out) != nil {
		return false
	}
	var trailing any
	return dec.Decode(&trailing) == io.EOF
}
func validRelay(raw string) (string, error) {
	u, e := url.Parse(strings.TrimSpace(raw))
	if e != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return "", errors.New("Enter a relay origin without path, credentials, or query")
	}
	if u.Scheme != "https" {
		ip := net.ParseIP(u.Hostname())
		if u.Scheme != "http" || ip == nil || !ip.IsPrivate() {
			return "", errors.New("Use HTTPS, or HTTP on a private LAN IP")
		}
	}
	return strings.TrimSuffix(u.String(), "/"), nil
}
func (s *server) limited(id string, max int) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	cut := now.Add(-time.Minute)
	for k, times := range s.rates {
		if len(times) == 0 || times[len(times)-1].Before(cut) {
			delete(s.rates, k)
		}
	}
	if len(s.rates) > 4096 {
		return true
	}
	times := s.rates[id]
	for len(times) > 0 && times[0].Before(cut) {
		times = times[1:]
	}
	if len(times) >= max {
		return true
	}
	s.rates[id] = append(times, now)
	return false
}

type upstream struct {
	Status int
	Body   []byte
}

func (s *server) relay(ctx context.Context, c connection, id, method, path, media string, body io.Reader) (upstream, error) {
	req, e := http.NewRequestWithContext(ctx, method, c.URL+path, body)
	if e != nil {
		return upstream{}, e
	}
	if c.Key != "" {
		req.Header.Set("Authorization", "Bearer "+c.Key)
	}
	if id != "" {
		req.Header.Set("X-WatchChat-User", id)
	}
	if media != "" {
		req.Header.Set("Content-Type", media)
	}
	resp, e := s.http.Do(req)
	if e != nil {
		return upstream{}, e
	}
	defer resp.Body.Close()
	b, e := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024+1))
	if e != nil || len(b) > 2*1024*1024 {
		return upstream{}, errors.New("relay response too large")
	}
	if resp.StatusCode >= 300 && resp.StatusCode < 400 {
		return upstream{}, errors.New("Relay redirects refused")
	}
	return upstream{resp.StatusCode, b}, nil
}
func (s *server) relayJSON(ctx context.Context, c connection, id, method, path string, payload any) (upstream, error) {
	var body io.Reader
	media := ""
	if payload != nil {
		b, e := json.Marshal(payload)
		if e != nil {
			return upstream{}, e
		}
		body = bytes.NewReader(b)
		media = "application/json"
	}
	return s.relay(ctx, c, id, method, path, media, body)
}
func fromRelay(u upstream, e error) *pluginv1.HandleHTTPResponse {
	if e != nil {
		return problem(502, "Discord relay unavailable. Try again.")
	}
	if u.Status == 401 || u.Status == 403 {
		return problem(403, "Room or relay access denied. Check your Discord membership and pairing.")
	}
	if u.Status == 429 {
		return problem(429, "Too many requests. Try again shortly.")
	}
	if u.Status >= 400 {
		return problem(u.Status, "Relay rejected the request. Check permissions or the pairing code.")
	}
	if u.Status == 204 {
		return response(204, "application/json", nil)
	}
	if !json.Valid(u.Body) {
		return problem(502, "Invalid relay response")
	}
	return response(u.Status, "application/json", u.Body)
}
func (s *server) Handle(ctx context.Context, req *pluginv1.HandleHTTPRequest) (*pluginv1.HandleHTTPResponse, error) {
	v, ok := httproute.ViewerOf(req)
	if !ok {
		return problem(401, "Sign in to Silo"), nil
	}
	method, path := req.GetMethod(), req.GetPath()
	if method == "GET" {
		switch path {
		case "/chat":
			return response(200, "text/html; charset=utf-8", chatHTML), nil
		case "/settings":
			if v.Admin {
				return response(200, "text/html; charset=utf-8", setupHTML), nil
			}
			return problem(403, "Administrator required"), nil
		case "/app.js":
			return response(200, "application/javascript; charset=utf-8", script), nil
		case "/style.css":
			return response(200, "text/css; charset=utf-8", style), nil
		}
	}
	if strings.HasPrefix(path, "/api/admin/") {
		if !v.Admin {
			return problem(403, "Administrator required"), nil
		}
		return s.admin(ctx, req), nil
	}
	if v.ProfileID == "" {
		return problem(403, "Select a Silo profile before opening JellyChat"), nil
	}
	c, e := s.load(ctx)
	if e != nil {
		return problem(503, "Silo plugin storage unavailable"), nil
	}
	if c.Key == "" || c.Namespace == "" {
		return problem(503, "JellyChat is not connected. Ask the administrator to configure it."), nil
	}
	id := viewerID(c, v)
	if method == "GET" && path == "/api/status" {
		u, e := s.relayJSON(ctx, c, id, "GET", "/v1/account?userId="+id, nil)
		if e != nil || u.Status != 200 {
			return fromRelay(u, e), nil
		}
		var account struct {
			Linked    bool
			Name      string
			AvatarUrl string
		}
		if json.Unmarshal(u.Body, &account) != nil {
			return problem(502, "Invalid relay account status"), nil
		}
		return jsonResponse(200, map[string]any{"Viewer": id, "Name": viewerName(v), "Guild": c.Guild, "Channel": c.Channel, "Linked": account.Linked, "DiscordName": account.Name, "AvatarUrl": account.AvatarUrl}), nil
	}
	// Fence old tabs after a profile switch or a relay reconfiguration.
	if query(req, "viewer") != id {
		return problem(409, "Silo profile or relay changed. Reopen JellyChat."), nil
	}
	if method == "POST" && path == "/api/account/pair" {
		var b struct{ Code string }
		if !parseJSON(req, &b) || !codePattern.MatchString(b.Code) {
			return problem(400, "Enter a valid Discord pairing code"), nil
		}
		if s.limited("pair:"+id, 8) {
			return problem(429, "Try again in a minute"), nil
		}
		return fromRelay(s.relayJSON(ctx, c, id, "POST", "/v1/account-pair", map[string]string{"UserId": id, "UserName": viewerName(v), "Code": b.Code})), nil
	}
	if method == "POST" && path == "/api/account/unlink" {
		var b struct{}
		if !parseJSON(req, &b) {
			return problem(400, "Invalid request"), nil
		}
		return fromRelay(s.relayJSON(ctx, c, id, "DELETE", "/v1/account?userId="+id, nil)), nil
	}
	if method == "GET" && path == "/api/rooms" {
		return fromRelay(s.relayJSON(ctx, c, id, "GET", "/v1/rooms", nil)), nil
	}
	room := query(req, "room")
	if !snowflake.MatchString(room) {
		return problem(400, "Invalid room"), nil
	}
	if method == "GET" && path == "/api/messages" {
		after := query(req, "after")
		if after == "" {
			after = "0"
		}
		if !snowflake.MatchString(after) {
			return problem(400, "Invalid message cursor"), nil
		}
		return fromRelay(s.relayJSON(ctx, c, id, "GET", "/v1/rooms/"+room+"/messages?after="+after, nil)), nil
	}
	if method == "GET" && path == "/api/members" {
		u, e := s.relayJSON(ctx, c, id, "GET", "/v1/manage/rooms/"+room+"/members", nil)
		if e != nil || u.Status != 200 {
			return fromRelay(u, e), nil
		}
		var members struct {
			Members []struct {
				Name, AvatarUrl       string
				Owner, ChannelAllowed bool
			}
		}
		if json.Unmarshal(u.Body, &members) != nil {
			return problem(502, "Invalid member list"), nil
		}
		return jsonResponse(200, members), nil
	}
	if method == "POST" && path == "/api/send" {
		if s.limited("send:"+id, 30) {
			return problem(429, "Slow down a moment"), nil
		}
		var b struct {
			Text     string
			Image    string
			ClientID string
		}
		if !parseJSON(req, &b) || !clientID.MatchString(b.ClientID) {
			return problem(400, "Invalid message"), nil
		}
		b.Text = strings.TrimSpace(b.Text)
		if len(utf16.Encode([]rune(b.Text))) > 2000 || (b.Text == "" && b.Image == "") {
			return problem(400, "Send text (up to 2000 characters) or an image"), nil
		}
		p := "/v1/rooms/" + room + "/messages?receipt=true&clientId=" + url.QueryEscape(b.ClientID)
		data := map[string]string{"Text": b.Text, "Username": viewerName(v)}
		if b.Image == "" {
			return fromRelay(s.relayJSON(ctx, c, id, "POST", p, data)), nil
		}
		img, e := base64.StdEncoding.DecodeString(b.Image)
		if e != nil || len(img) > maxImage {
			return problem(400, "Choose an image up to 2 MiB"), nil
		}
		var ext string
		switch http.DetectContentType(img) {
		case "image/jpeg":
			ext = ".jpg"
		case "image/png":
			ext = ".png"
		case "image/gif":
			ext = ".gif"
		case "image/webp":
			ext = ".webp"
		default:
			return problem(400, "Only JPEG, PNG, GIF and WebP are supported"), nil
		}
		var buf bytes.Buffer
		w := multipart.NewWriter(&buf)
		meta, _ := json.Marshal(data)
		_ = w.WriteField("payload_json", string(meta))
		f, e := w.CreateFormFile("file", "image"+ext)
		if e != nil {
			return problem(500, "Could not prepare image"), nil
		}
		_, _ = f.Write(img)
		_ = w.Close()
		return fromRelay(s.relay(ctx, c, id, "POST", p, w.FormDataContentType(), &buf)), nil
	}
	return problem(404, "Unknown route"), nil
}
func (s *server) admin(ctx context.Context, req *pluginv1.HandleHTTPRequest) *pluginv1.HandleHTTPResponse {
	c, e := s.load(ctx)
	if e != nil {
		return problem(503, "Silo encrypted plugin storage unavailable")
	}
	if req.GetMethod() == "GET" && req.GetPath() == "/api/admin/status" {
		return jsonResponse(200, map[string]any{"Connected": c.Key != "", "URL": c.URL, "Guild": c.Guild, "Channel": c.Channel})
	}
	if req.GetMethod() != "POST" {
		return problem(404, "Unknown route")
	}
	if req.GetPath() == "/api/admin/test" {
		var b struct{}
		if !parseJSON(req, &b) {
			return problem(400, "Invalid request")
		}
		if c.Key == "" {
			return problem(400, "Connect the relay first")
		}
		return fromRelay(s.relayJSON(ctx, c, "", "GET", "/v1/info", nil))
	}
	if req.GetPath() != "/api/admin/connect" {
		return problem(404, "Unknown route")
	}
	var b struct{ URL, Code, Key string }
	if !parseJSON(req, &b) || (b.Code == "") == (b.Key == "") {
		return problem(400, "Enter exactly one pairing code or existing relay key")
	}
	base, e := validRelay(b.URL)
	if e != nil {
		return problem(400, e.Error())
	}
	if s.limited("admin-connect", 10) {
		return problem(429, "Try again in a minute")
	}
	next := connection{URL: base, Key: b.Key}
	if b.Code != "" {
		if !codePattern.MatchString(b.Code) {
			return problem(400, "Invalid pairing code")
		}
		u, e := s.relayJSON(ctx, next, "", "POST", "/v1/pair", map[string]string{"Code": b.Code, "Label": "Silo JellyChat"})
		if e != nil || u.Status != 200 {
			return fromRelay(u, e)
		}
		var out struct{ Key string }
		if json.Unmarshal(u.Body, &out) != nil || out.Key == "" {
			return problem(502, "Relay did not provide a key")
		}
		next.Key = out.Key
	}
	if len(next.Key) < 16 || len(next.Key) > 512 || strings.ContainsAny(next.Key, "\r\n") {
		return problem(400, "Invalid relay key")
	}
	// Prove possession before persisting. Do not return or log secret values.
	u, e := s.relayJSON(ctx, next, "", "GET", "/v1/info", nil)
	if e != nil || u.Status != 200 {
		return fromRelay(u, e)
	}
	var info struct{ GuildName, ChannelName string }
	if json.Unmarshal(u.Body, &info) != nil {
		return problem(502, "Invalid relay information")
	}
	next.Guild = info.GuildName
	next.Channel = info.ChannelName
	if c.Namespace != "" {
		next.Namespace = c.Namespace
	} else {
		next.Namespace, e = namespace()
		if e != nil {
			return problem(500, "Could not create identity namespace")
		}
	}
	if e = s.save(ctx, next); e != nil {
		return problem(503, "Could not save the relay connection")
	}
	return jsonResponse(200, map[string]string{"Guild": next.Guild, "Channel": next.Channel})
}
