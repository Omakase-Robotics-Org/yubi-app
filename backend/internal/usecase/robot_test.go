package usecase

import (
	"context"
	"testing"

	"github.com/airoa-org/yubi-app/backend/internal/domain/model"
	"github.com/airoa-org/yubi-app/backend/internal/repository"
)

// stubLocationRepo is a hand-rolled fake for repository.Location. Only GetByID
// is exercised by the robot usecase.
type stubLocationRepo struct {
	byID       map[string]model.Location
	err        error
	calledWith []string
}

func (s *stubLocationRepo) Create(_ context.Context, _ repository.DBConn, loc model.Location) (model.Location, error) {
	return loc, nil
}

func (s *stubLocationRepo) GetByID(_ context.Context, _ repository.DBConn, id string) (model.Location, error) {
	s.calledWith = append(s.calledWith, id)
	if s.err != nil {
		return model.Location{}, s.err
	}
	loc, ok := s.byID[id]
	if !ok {
		return model.Location{}, errLocationNotFoundForTest
	}
	return loc, nil
}

func (s *stubLocationRepo) List(_ context.Context, _ repository.DBConn, _ repository.LocationListFilter, _, _ int) (model.Locations, int, error) {
	return nil, 0, nil
}

func (s *stubLocationRepo) Update(_ context.Context, _ repository.DBConn, loc model.Location) (model.Location, error) {
	return loc, nil
}

func (s *stubLocationRepo) Delete(_ context.Context, _ repository.DBConn, _ string) error { return nil }

type testError string

func (e testError) Error() string { return string(e) }

const errLocationNotFoundForTest = testError("location not found")

func existingRobot() model.Robot {
	robotType := "yubi-stationary"
	return model.Robot{
		IDNatural:      "robot-1",
		OrganizationID: "org-1",
		LocationID:     "loc-old",
		LocationName:   "Sample Location",
		Name:           "yubi-1",
		RobotType:      &robotType,
	}
}

// A robot's location is stamped into every recording's meta.json and becomes the
// `site=…/location=…` segments of its object key, so PUT /robots/{id} dropping
// location_id filed every episode under a stale location. Guard against a
// regression.
func TestRobotUpdateAppliesLocationID(t *testing.T) {
	locRepo := &stubLocationRepo{byID: map[string]model.Location{
		"loc-new": {IDNatural: "loc-new", OrganizationID: "org-1", SiteID: "site-1", Name: "meguro"},
	}}
	uc := &robot{locationRepo: locRepo}

	got, err := uc.update(context.Background(), existingRobot(), RobotUpdateInput{
		ID:         "robot-1",
		LocationID: "loc-new",
	})
	if err != nil {
		t.Fatalf("update() unexpected error: %v", err)
	}
	if got.LocationID != "loc-new" {
		t.Errorf("update() LocationID = %q, want %q", got.LocationID, "loc-new")
	}
	if len(locRepo.calledWith) != 1 || locRepo.calledWith[0] != "loc-new" {
		t.Errorf("update() looked up locations %v, want [loc-new]", locRepo.calledWith)
	}
}

func TestRobotUpdateKeepsLocationWhenNotRequested(t *testing.T) {
	locRepo := &stubLocationRepo{}
	uc := &robot{locationRepo: locRepo}

	name := "yubi-1-renamed"
	got, err := uc.update(context.Background(), existingRobot(), RobotUpdateInput{
		ID:   "robot-1",
		Name: &name,
	})
	if err != nil {
		t.Fatalf("update() unexpected error: %v", err)
	}
	if got.LocationID != "loc-old" {
		t.Errorf("update() LocationID = %q, want it left at %q", got.LocationID, "loc-old")
	}
	if len(locRepo.calledWith) != 0 {
		t.Errorf("update() looked up locations %v, want no lookup", locRepo.calledWith)
	}
}

func TestRobotUpdateRejectsUnknownLocation(t *testing.T) {
	uc := &robot{locationRepo: &stubLocationRepo{byID: map[string]model.Location{}}}

	if _, err := uc.update(context.Background(), existingRobot(), RobotUpdateInput{
		ID:         "robot-1",
		LocationID: "loc-missing",
	}); err == nil {
		t.Fatal("update() with an unknown location_id returned no error")
	}
}

func TestRobotUpdateRejectsCrossOrgLocation(t *testing.T) {
	uc := &robot{locationRepo: &stubLocationRepo{byID: map[string]model.Location{
		"loc-other": {IDNatural: "loc-other", OrganizationID: "org-2", SiteID: "site-2", Name: "other org site"},
	}}}

	if _, err := uc.update(context.Background(), existingRobot(), RobotUpdateInput{
		ID:         "robot-1",
		LocationID: "loc-other",
	}); err == nil {
		t.Fatal("update() with a cross-organization location_id returned no error")
	}
}

// organization_id is never written by the persistence layer, so accepting a
// different one must fail loudly rather than pretend to succeed.
func TestRobotUpdateRejectsOrganizationMove(t *testing.T) {
	uc := &robot{locationRepo: &stubLocationRepo{}}

	if _, err := uc.update(context.Background(), existingRobot(), RobotUpdateInput{
		ID:             "robot-1",
		OrganizationID: "org-2",
	}); err == nil {
		t.Fatal("update() with a different organization_id returned no error")
	}
}

func TestRobotUpdateAllowsUnchangedOrganization(t *testing.T) {
	uc := &robot{locationRepo: &stubLocationRepo{}}

	if _, err := uc.update(context.Background(), existingRobot(), RobotUpdateInput{
		ID:             "robot-1",
		OrganizationID: "org-1",
	}); err != nil {
		t.Fatalf("update() with the robot's own organization_id failed: %v", err)
	}
}
