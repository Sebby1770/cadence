import { describe, it, expect } from 'vitest'
import { DEMO_REFERENCE } from '@/data/mock'
import type { Employee, Shift, SwapRequest } from '@/data/types'
import { demoExchange, exchangeIssue, exchangePlanner, incomingCount, liveOffer, weekImpact, type ExchangeData } from './exchange'

const base = DEMO_REFERENCE.employees[0]
const employees: Employee[] = ['a','b','c'].map((id) => ({ ...base, id, skills:['Opening'],
  availability:{ ...base.availability, max:4, windows:{} } }))
const a: Shift = { id:'1', date:'2030-04-01', start:480, end:750, breakMin:30, employeeId:'a',
  positionId:base.positionId, departmentId:base.departmentId, locationId:base.homeLocationId,
  status:'published', requiredSkills:['Opening'], updatedAt:'v1' }
const b = { ...a, id:'2', date:'2030-04-02', employeeId:'b', updatedAt:'v2' }
const offer: SwapRequest = { id:'pair', createdAt:'', shiftId:a.id, returnShiftId:b.id, fromEmployeeId:'a',
  toEmployeeId:'b', status:'pending', kind:'swap', offeredVersion:'v1', returnVersion:'v2' }
const team: SwapRequest = { id:'team', createdAt:'', shiftId:b.id, fromEmployeeId:'b',
  toEmployeeId:null, status:'pending', kind:'offer-all', offeredVersion:'v2' }
const data: ExchangeData = { shifts:[a,b], employees, leaves:[], swaps:[offer,team], now:new Date(2030,3,1,7) }
const accept = { actor:'b', action:'accept' as const, offer }

describe('shift exchange', () => {
  it('returns both shifts before evaluating weekly limits and overlapping times', () => {
    const planner = exchangePlanner(data)
    expect(planner.fit(a,'b')).toBeUndefined()
    expect(planner.trade(a,b)).toMatchObject({ after:4, theirHours:4 })
    expect(planner.matches(a).map((m) => m.shift)).toEqual([b])
    const overlapping = { ...b,date:a.date }
    expect(exchangePlanner({ ...data,shifts:[a,overlapping] }).trade(a,overlapping)).toBeTruthy()
    expect(exchangeIssue(data,accept)).toBeNull()
  })

  it('checks both sides for skills, leave, availability and bookings at other sites', () => {
    expect(exchangePlanner(data).trade(a,{ ...b,requiredSkills:['Closing'] })).toBeUndefined()
    expect(exchangePlanner({ ...data,leaves:[{ id:'l',status:'pending',employeeId:'a',type:'annual',
      start:b.date,end:b.date,days:1,reason:'',createdAt:'' }] }).trade(a,b)).toBeUndefined()
    const away = { ...employees[1], availability:{ ...employees[1].availability, vacationMode:true } }
    expect(exchangePlanner({ ...data,employees:[employees[0],away] }).trade(a,b)).toBeUndefined()
    const overnight = { ...b, id:'3', locationId:'another', date:'2030-03-31', start:1370, end:1930 }
    expect(exchangePlanner({ ...data,shifts:[a,b,overnight] }).trade(a,b)).toBeUndefined()
  })

  it('expires stale or started exchanges and keeps them out of direct counts', () => {
    expect(incomingCount(data.swaps,data.shifts,'b',data.now)).toBe(1)
    expect(liveOffer(offer,[a,{ ...b,updatedAt:'v3' }],data.now)).toBe(false)
    expect(incomingCount(data.swaps,data.shifts,'b',new Date(2030,3,1,8))).toBe(0)
    expect(exchangeIssue(data,{ ...accept,offer:{ ...offer,returnShiftId:undefined } })).toBeTruthy()
  })

  it('never treats an old unaddressed direct note as a team offer', () => {
    expect(liveOffer({ ...team, kind:'offer-selected' },data.shifts,data.now)).toBe(false)
  })

  it('reserves acceptance for the recipient and withdrawal for the sender', () => {
    expect(exchangeIssue(data,{ ...accept,actor:'c' })).toBeTruthy()
    expect(exchangeIssue(data,{ ...accept,actor:'a' })).toBeTruthy()
    expect(exchangeIssue(data,{ ...accept,action:'withdraw' })).toBeTruthy()
    expect(exchangeIssue(data,{ ...accept,action:'withdraw',actor:'a' })).toBeNull()
    expect(exchangeIssue(data,{ ...accept,action:'send',actor:'a' })).toMatch(/Withdraw/)
    expect(exchangeIssue(data,{ ...accept,action:'decline' })).toBeNull()
    expect(exchangeIssue(data,{ ...accept,offer:team,actor:'c',action:'decline' })).toBeTruthy()
  })

  it('reassigns both legs and closes competing offers without altering the input', () => {
    const receipt = demoExchange(data,accept,'company',(key) => key)
    expect(receipt.shifts.map((s) => s.employeeId)).toEqual(['b','a'])
    expect(receipt.swaps.map((s) => s.status)).toEqual(['approved','closed'])
    expect(data.shifts.map((s) => s.employeeId)).toEqual(['a','b'])
    expect(exchangeIssue({ ...data,swaps:receipt.swaps },accept)).toBeTruthy()
  })

  it('captures the first eligible team recipient and only changes one shift', () => {
    const claim = { ...accept,actor:'c',offer:team }
    expect(exchangeIssue(data,claim)).toBeNull()
    const receipt = demoExchange(data,claim,'company',(key) => key)
    expect(receipt.shifts).toMatchObject([{ id:'2',employeeId:'c' }])
    expect(receipt.swaps[0].toEmployeeId).toBe('c')
    expect(receipt.swaps[1].status).toBe('closed')
  })

  it('splits paid hours across weeks and excludes drafts from scheduled totals', () => {
    const take = { ...b,date:'2030-04-08' }
    expect(weekImpact([a,take,{ ...a,id:'draft',status:'draft' }],'a',a,take)).toEqual([
      { monday:'2030-04-01',before:4,after:0 },{ monday:'2030-04-08',before:0,after:4 },
    ])
  })
})
