package controller

import (
	"context"
	"testing"

	"github.com/airoa-org/yubi-app/backend/internal/domain/model"
	"github.com/airoa-org/yubi-app/backend/internal/gen/openapi"
	"github.com/airoa-org/yubi-app/backend/internal/repository"
	"github.com/airoa-org/yubi-app/backend/internal/usecase"
)

// stubRobotUsecase records the input the controller builds so the mapping from
// the HTTP body can be asserted without a database.
type stubRobotUsecase struct {
	lastUpdateInput usecase.RobotUpdateInput
	robot           model.Robot
}

func (s *stubRobotUsecase) Create(_ context.Context, _ usecase.RobotCreateInput) (model.Robot, error) {
	return s.robot, nil
}

func (s *stubRobotUsecase) GetByID(_ context.Context, _ string) (model.Robot, error) {
	return s.robot, nil
}

func (s *stubRobotUsecase) List(_ context.Context, _ repository.RobotListFilter, _, _ int) (model.Robots, int, error) {
	return nil, 0, nil
}

func (s *stubRobotUsecase) ListTypes(_ context.Context, _ repository.RobotTypeFilter) ([]string, error) {
	return nil, nil
}

func (s *stubRobotUsecase) Update(_ context.Context, input usecase.RobotUpdateInput) (model.Robot, error) {
	s.lastUpdateInput = input
	return s.robot, nil
}

func (s *stubRobotUsecase) Delete(_ context.Context, _ string) error { return nil }

// PUT /robots/{robotId} used to drop location_id on the floor: the request was
// accepted with 200 and the robot kept its old location, so every recording
// stayed filed under the seeded location in its S3 key.
func TestUpdateRobotByIdForwardsLocationID(t *testing.T) {
	robotType := "yubi-stationary"
	stub := &stubRobotUsecase{robot: model.Robot{
		IDNatural:      "robot-1",
		OrganizationID: "org-1",
		LocationID:     "loc-new",
		Name:           "yubi-1",
		RobotType:      &robotType,
	}}
	c := &controller{robotUsecase: stub}

	locationID := "loc-new"
	organizationID := "org-1"
	if _, err := c.UpdateRobotById(context.Background(), openapi.UpdateRobotByIdRequestObject{
		RobotId: "robot-1",
		Body: &openapi.UpdateRobotByIdJSONRequestBody{
			LocationId:     &locationID,
			OrganizationId: &organizationID,
		},
	}); err != nil {
		t.Fatalf("UpdateRobotById() unexpected error: %v", err)
	}

	if stub.lastUpdateInput.LocationID != locationID {
		t.Errorf("UpdateRobotById() forwarded LocationID = %q, want %q", stub.lastUpdateInput.LocationID, locationID)
	}
	if stub.lastUpdateInput.OrganizationID != organizationID {
		t.Errorf("UpdateRobotById() forwarded OrganizationID = %q, want %q", stub.lastUpdateInput.OrganizationID, organizationID)
	}
}

func TestUpdateRobotByIdLeavesLocationUnsetWhenAbsent(t *testing.T) {
	robotType := "yubi-stationary"
	stub := &stubRobotUsecase{robot: model.Robot{
		IDNatural:      "robot-1",
		OrganizationID: "org-1",
		LocationID:     "loc-old",
		Name:           "yubi-1",
		RobotType:      &robotType,
	}}
	c := &controller{robotUsecase: stub}

	name := "yubi-1-renamed"
	if _, err := c.UpdateRobotById(context.Background(), openapi.UpdateRobotByIdRequestObject{
		RobotId: "robot-1",
		Body:    &openapi.UpdateRobotByIdJSONRequestBody{Name: &name},
	}); err != nil {
		t.Fatalf("UpdateRobotById() unexpected error: %v", err)
	}

	if stub.lastUpdateInput.LocationID != "" {
		t.Errorf("UpdateRobotById() forwarded LocationID = %q, want empty", stub.lastUpdateInput.LocationID)
	}
}
