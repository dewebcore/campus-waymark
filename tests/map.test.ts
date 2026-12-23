import test from 'node:test';
import assert from 'node:assert/strict';
import { describeStep, distanceMeters, estimateRoute, formatDistance, formatDuration, locationFailure, matchLocations, nearestLandmark, shouldReroute, toRoute, type CampusLocation } from '../src/map-utils.ts';

const place=(id:string,name:string,lat:number,lng:number,extra:Partial<CampusLocation>={}):CampusLocation=>({id,name,category:'library',description:'',aliases:'',lat,lng,source:'test',verified:false,verifiedAt:'',updatedAt:'',...extra});
test('distance, formatting and estimates',()=>{
  const d=distanceMeters({lat:0,lng:0},{lat:0,lng:0.01});assert.ok(d>1100&&d<1120);
  assert.equal(formatDistance(640),'640 m');assert.equal(formatDistance(1530),'1.5 km');assert.equal(formatDistance(12400),'12 km');
  assert.equal(formatDuration(20),'1 min');assert.equal(formatDuration(512),'9 min');assert.equal(formatDuration(4000),'1 h 7 min');
  const e=estimateRoute({lat:0,lng:0},{lat:0,lng:0.01});assert.equal(e.kind,'estimate');assert.ok(e.distance>d);assert.equal(e.steps.length,0);
  assert.deepEqual(toRoute({distance:1,duration:1,geometry:[[4.5,7.5]],steps:[]}).geometry,[[7.5,4.5]]);
});
test('search ranks exact, prefix, alias and puts verified first',()=>{
  const list=[place('1','Science Library',1,1),place('2','Library',1,1),place('3','Main Hall',1,1,{aliases:'Great hall library annex'}),place('4','Library Annex',1,1,{verified:true})];
  assert.deepEqual(matchLocations(list,'library').map(l=>l.id),['2','4','3','1']);
  assert.equal(matchLocations(list,'zzz').length,0);
  assert.equal(matchLocations(list,'','hostel').length,0);
});
test('step wording and landmarks',()=>{
  const step=(type:string,modifier='',name='')=>({distance:10,duration:8,name,type,modifier,location:[0,0]});
  assert.equal(describeStep(step('turn','left','Library Avenue')),'Turn left onto Library Avenue');
  assert.equal(describeStep(step('depart','north','Faculty Road')),'Head north on Faculty Road');
  assert.equal(describeStep(step('arrive')),'Arrive at your destination');
  const near=place('a','Bank',7.5,4.5),far=place('b','Gate',7.6,4.6);
  assert.equal(nearestLandmark({lat:7.5001,lng:4.5001},[near,far],'x')?.id,'a');
  assert.equal(nearestLandmark({lat:7.5001,lng:4.5001},[near],'a'),null,'destination is not its own landmark');
  assert.equal(nearestLandmark({lat:7.55,lng:4.55},[near],'x'),null,'nothing within range');
});
test('geolocation failures and rerouting threshold',()=>{
  assert.equal(locationFailure(1),'denied');assert.equal(locationFailure(2),'unavailable');assert.equal(locationFailure(3),'timeout');
  const a={lat:7.5,lng:4.5},moved={lat:7.5006,lng:4.5};
  assert.equal(shouldReroute(null,a,0,0),true);
  assert.equal(shouldReroute(a,{lat:7.50001,lng:4.5},0,60000),false,'GPS jitter');
  assert.equal(shouldReroute(a,moved,0,5000),false,'too soon');
  assert.equal(shouldReroute(a,moved,0,20000),true);
});
